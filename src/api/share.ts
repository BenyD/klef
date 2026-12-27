import { Hono } from "hono";
import type { AuthVariables } from "./middleware.ts";
import { isWrappedKey, type TeamInfo } from "../shared/api-types.ts";
import { effectiveEnvironment } from "../shared/env-from-name.ts";
import {
  browserOnly,
  envKeyLabel,
  firstWorkspaceWrapError,
  isUnchangedGuard,
  logEvent,
  unchangedGuard,
  workspaceAccess,
} from "./team-access.ts";

// Making a workspace shareable, on its first invite (design 6.2). The
// workspace keeps its id, name and projects; what changes is the keys.
//
// The owner's browser makes a workspace key and one key per environment of
// each project, encrypts every version again under those (history included),
// checks each opens to the same text, and sends it all here at once. This
// route swaps the lot in one batch, so the workspace is either still private
// under the owner's DEK or fully shared, never half of each. The batch
// re-checks that the files and versions are exactly the ones read below, so
// a push that lands meanwhile fails the conversion and the client retries.
export const share = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

/** Refused rather than half-applied: a request this large may not fit in memory. */
export const MAX_SHARE_VERSIONS = 5000;
export const MAX_SHARE_BYTES = 30 * 1024 * 1024;

/** D1 caps one bound value at 2 MB, so blobs go in several parameters. */
const CHUNK_CHARS = 1_000_000;

interface ShareBody {
  wrappedKey?: unknown;
  envKeys?: unknown;
  versions?: unknown;
}

const labelKey = (projectId: string, environment: string) => `${projectId}\n${environment}`;

/** Split rows into JSON arrays of about CHUNK_CHARS each. */
function jsonChunks(rows: readonly unknown[]): string[] {
  const chunks: string[] = [];
  let parts: string[] = [];
  let size = 0;
  for (const row of rows) {
    const text = JSON.stringify(row);
    if (parts.length && size + text.length > CHUNK_CHARS) {
      chunks.push(`[${parts.join(",")}]`);
      parts = [];
      size = 0;
    }
    parts.push(text);
    size += text.length + 1;
  }
  if (parts.length) chunks.push(`[${parts.join(",")}]`);
  return chunks;
}

share.post("/workspaces/:id/team", async (c) => {
  const blocked = browserOnly(c);
  if (blocked) return blocked;
  const db = c.env.DB;
  const userId = c.get("user").id;
  const bad = (error: string, status: 400 | 404 | 409 | 413 = 400) => c.json({ ok: false, error }, status);
  const changed = () =>
    c.json({ ok: false, error: "The workspace changed while it was being shared. Try again.", code: "workspace_changed" }, 409);

  const ws = await workspaceAccess(db, userId, c.req.param("id"));
  if (!ws || ws.role !== "owner") return bad("Not found", 404);
  if (ws.isTeam) return c.json({ ok: false, error: "This workspace is already shared", code: "already_shared" }, 409);
  const workspaceId = ws.workspaceId;

  const tooBig = "This workspace is too large to share at once. Move some projects to another workspace first.";
  if (Number(c.req.header("content-length") ?? 0) > MAX_SHARE_BYTES) return bad(tooBig, 413);
  const body = (await c.req.json().catch(() => null)) as ShareBody | null;
  if (!body || !Array.isArray(body.envKeys) || !Array.isArray(body.versions)) return bad("Invalid payload");
  if (body.versions.length > MAX_SHARE_VERSIONS) return bad(tooBig, 413);
  const wrapError = await firstWorkspaceWrapError(db, userId, body.wrappedKey);
  if (wrapError) return bad(wrapError.error, wrapError.status);

  // Everything in the workspace, as stored now. A file with no label takes
  // the one its name implies, as a new file in a shared workspace does: a
  // `.env.production` must not land under the unlabelled key that a
  // Developer is given.
  const files = (
    await db
      .prepare("SELECT f.id, f.project_id, f.name, f.environment, json_array(f.id, f.name, f.environment) AS state FROM env_files f JOIN projects p ON p.id = f.project_id WHERE p.workspace_id = ?")
      .bind(workspaceId)
      .all<{ id: string; project_id: string; name: string; environment: string | null; state: string }>()
  ).results;
  const environmentOf = new Map(files.map((f) => [f.id, effectiveEnvironment(f.name, f.environment)]));
  const stored = (
    await db
      .prepare(
        `SELECT v.id, v.env_file_id, f.project_id FROM env_versions v
         JOIN env_files f ON f.id = v.env_file_id JOIN projects p ON p.id = f.project_id WHERE p.workspace_id = ?`,
      )
      .bind(workspaceId)
      .all<{ id: string; env_file_id: string; project_id: string }>()
  ).results;

  // One fresh key per environment each project uses.
  const needed = new Set(files.map((f) => labelKey(f.project_id, envKeyLabel(environmentOf.get(f.id) ?? null))));
  const envKeys = new Map<string, { id: string; projectId: string; environment: string; adminWrapped: string }>();
  for (const k of body.envKeys as { projectId?: unknown; environment?: unknown; adminWrapped?: unknown }[]) {
    if (typeof k?.projectId !== "string" || typeof k.environment !== "string" || !isWrappedKey(k.adminWrapped)) return bad("Invalid keys");
    const key = labelKey(k.projectId, k.environment);
    if (envKeys.has(key)) return bad("Invalid keys");
    envKeys.set(key, { id: crypto.randomUUID(), projectId: k.projectId, environment: k.environment, adminWrapped: JSON.stringify(k.adminWrapped) });
  }
  if (envKeys.size !== needed.size || [...needed].some((k) => !envKeys.has(k))) return changed();

  // Every stored version, once, under the key its file's environment takes.
  const byId = new Map(stored.map((v) => [v.id, v]));
  const rows: { id: string; scope: string; blob: string }[] = [];
  const seen = new Set<string>();
  for (const v of body.versions as { id?: unknown; environment?: unknown; blob?: unknown }[]) {
    if (typeof v?.id !== "string" || typeof v.environment !== "string" || !isWrappedKey(v.blob) || seen.has(v.id)) return bad("Invalid versions");
    seen.add(v.id);
    const at = byId.get(v.id);
    if (!at || envKeyLabel(environmentOf.get(at.env_file_id) ?? null) !== v.environment) return changed();
    rows.push({ id: v.id, scope: envKeys.get(labelKey(at.project_id, v.environment))!.id, blob: JSON.stringify(v.blob) });
  }
  if (rows.length !== stored.length) return changed();

  const now = new Date().toISOString();
  const inWorkspace = "JOIN projects p ON p.id = f.project_id WHERE p.workspace_id = ?1";
  const versionIds = `SELECT v.id FROM env_versions v JOIN env_files f ON f.id = v.env_file_id ${inWorkspace}`;
  const fileStates = `SELECT json_array(f.id, f.name, f.environment) AS state FROM env_files f ${inWorkspace}`;
  const keyRows = jsonChunks([...envKeys.values()]);
  const statements: D1PreparedStatement[] = [
    unchangedGuard(
      db,
      `NOT EXISTS (SELECT 1 FROM workspaces WHERE id = ?1 AND key_gen IS NULL)
       OR (SELECT count(*) FROM (${versionIds})) <> ?3
       OR EXISTS (SELECT 1 FROM (${versionIds}) WHERE id NOT IN (SELECT value FROM json_each(?2)))
       OR (SELECT count(*) FROM (${fileStates})) <> ?5
       OR EXISTS (SELECT 1 FROM (${fileStates}) WHERE state NOT IN (SELECT value FROM json_each(?4)))`,
      workspaceId,
      JSON.stringify(stored.map((v) => v.id)),
      stored.length,
      JSON.stringify(files.map((f) => f.state)),
      files.length,
    ),
    db.prepare("UPDATE workspaces SET key_gen = 1, rotation_due = 0 WHERE id = ?").bind(workspaceId),
    db
      .prepare(
        `INSERT INTO workspace_members (workspace_id, user_id, role, wrapped_key, key_gen, created_at)
         VALUES (?, ?, 'owner', ?, 1, ?)`,
      )
      .bind(workspaceId, userId, JSON.stringify(body.wrappedKey), now),
    ...keyRows.map((json) =>
      db
        .prepare(
          `INSERT INTO env_keys (id, project_id, environment, gen, created_at)
           SELECT value ->> 'id', value ->> 'projectId', value ->> 'environment', 1, ?2 FROM json_each(?1)`,
        )
        .bind(json, now),
    ),
    ...keyRows.map((json) =>
      db
        .prepare(
          `INSERT INTO env_key_gens (env_key_id, gen, workspace_gen, admin_wrapped, prev_wrapped, created_at)
           SELECT value ->> 'id', 1, 1, value ->> 'adminWrapped', NULL, ?2 FROM json_each(?1)`,
        )
        .bind(json, now),
    ),
    ...jsonChunks(files.filter((f) => f.environment !== environmentOf.get(f.id)).map((f) => ({ id: f.id, environment: environmentOf.get(f.id) }))).map((json) =>
      db
        .prepare(
          `UPDATE env_files SET environment = j.value ->> 'environment'
           FROM json_each(?1) AS j WHERE env_files.id = j.value ->> 'id'`,
        )
        .bind(json),
    ),
    ...jsonChunks(rows).map((json) =>
      db
        .prepare(
          `UPDATE env_versions SET blob = j.value ->> 'blob', key_scope = j.value ->> 'scope', key_gen = 1
           FROM json_each(?1) AS j WHERE env_versions.id = j.value ->> 'id'`,
        )
        .bind(json),
    ),
    logEvent(db, workspaceId, userId, "workspace.shared", {}),
  ];

  try {
    await db.batch(statements);
  } catch (err) {
    if (isUnchangedGuard(err)) return changed();
    throw err;
  }
  return c.json({ id: workspaceId, team: { keyGen: 1, role: "owner", members: 1 } satisfies TeamInfo });
});
