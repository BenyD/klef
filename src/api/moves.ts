import { Hono } from "hono";
import type { AuthVariables } from "./middleware.ts";
import { isWrappedKey, normalizeEnvironment } from "../shared/api-types.ts";
import { effectiveEnvironment } from "../shared/env-from-name.ts";
import { presetAccess, type MemberPreset } from "../shared/team-roles.ts";
import {
  browserOnly,
  envKeyLabel,
  isAdminRole,
  isUnchangedGuard,
  logEvent,
  unchangedGuard,
  workspaceAccess,
} from "./team-access.ts";

// Moving a project between workspaces: personal to team, team to team, and
// team back to the mover's own personal workspace (design 6.3).
//
// The mover's browser re-encrypts every version of every file (history
// included) for the target: under fresh environment keys when the target is
// a team, under their own DEK when it is personal. It checks each new blob
// decrypts to the original text before sending, so the plaintext stays byte
// for byte. This route then swaps everything in one batch: the project's
// workspace, its environment keys, its grants, and every version's blob and
// key label. The project keeps its id, so `.klef.json` links survive.
//
// The batch must cover every version the project has, so a push that lands
// mid-move makes the move fail (and the client retries) rather than leaving
// one version behind under a key nobody holds any more. The request is
// checked against the versions read below, and the batch re-checks that the
// project still has exactly those versions, and its files the same names and
// labels, so a push or a rename that lands between that read and the batch
// fails the move too.
export const moves = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

/** A request this large is refused rather than half-applied. */
export const MAX_MOVE_VERSIONS = 2000;

interface MoveBody {
  targetWorkspaceId?: unknown;
  envKeys?: unknown;
  versions?: unknown;
}

moves.post("/projects/:id/move", async (c) => {
  const blocked = browserOnly(c);
  if (blocked) return blocked;
  const userId = c.get("user").id;
  const projectId = c.req.param("id");
  const bad = (error: string, status: 400 | 403 | 404 | 409 = 400) => c.json({ ok: false, error }, status);
  const changed = "The project changed while it was being moved. Try again.";

  const project = await c.env.DB.prepare("SELECT id, workspace_id, name FROM projects WHERE id = ?")
    .bind(projectId)
    .first<{ id: string; workspace_id: string; name: string }>();
  const source = project ? await workspaceAccess(c.env.DB, userId, project.workspace_id) : null;
  if (!project || !source) return bad("Not found", 404);

  const body = (await c.req.json().catch(() => null)) as MoveBody | null;
  if (!body || typeof body.targetWorkspaceId !== "string" || body.targetWorkspaceId === project.workspace_id) {
    return bad("Pick another workspace to move to");
  }
  const target = await workspaceAccess(c.env.DB, userId, body.targetWorkspaceId);
  if (!target) return bad("Not found", 404);

  // Who may move what: the team owns a team's data, so taking a project out
  // of a team takes an admin of it, and it can only go to the mover's own
  // personal workspace. Putting one into a team takes an admin of that team.
  if (!isAdminRole(source.role)) return bad("Only a team admin can move this project", 403);
  if (!isAdminRole(target.role)) return bad("Only a team admin can move a project into this team", 403);
  if (!target.isTeam && target.ownerId !== userId) return bad("Not found", 404);

  // Every version of every file in the project, as stored now.
  const stored = await c.env.DB.prepare(
    `SELECT v.id, v.env_file_id FROM env_versions v JOIN env_files f ON f.id = v.env_file_id WHERE f.project_id = ?`,
  )
    .bind(projectId)
    .all<{ id: string; env_file_id: string }>();
  // Read after the versions, so every version above finds its file here
  // unless the file was deleted meanwhile.
  const files = (
    await c.env.DB.prepare("SELECT id, name, environment, json_array(id, name, environment) AS state FROM env_files WHERE project_id = ?")
      .bind(projectId)
      .all<{ id: string; name: string; environment: string | null; state: string }>()
  ).results;
  // Into a team, a file with no label takes the one its name implies, as a
  // new file there does: a `.env.production` must not land under the
  // unlabelled key that a Developer is given. A personal workspace has one
  // key for everything, so labels stay as they are.
  const environmentOf = new Map(
    files.map((f) => [f.id, target.isTeam ? effectiveEnvironment(f.name, f.environment) : f.environment]),
  );
  if (stored.results.some((v) => !environmentOf.has(v.env_file_id))) return bad(changed, 409);
  const versionEnv = new Map(stored.results.map((v) => [v.id, envKeyLabel(environmentOf.get(v.env_file_id) ?? null)]));
  const labels = new Set([...environmentOf.values()].map(envKeyLabel));

  if (!Array.isArray(body.versions) || body.versions.length > MAX_MOVE_VERSIONS) return bad("Invalid versions");
  const versions = body.versions as { id?: unknown; blob?: unknown; keyGen?: unknown }[];
  if (versions.length !== stored.results.length || new Set(versions.map((v) => v.id)).size !== versions.length) {
    return bad(changed, 409);
  }

  // A team target gets one fresh environment key per label the project uses,
  // stored under its workspace key. The keys themselves never reach here.
  const envKeyIds = new Map<string, string>();
  const statements: D1PreparedStatement[] = [];
  const now = new Date().toISOString();
  if (target.isTeam) {
    const envKeys = Array.isArray(body.envKeys) ? (body.envKeys as { environment?: unknown; adminWrapped?: unknown; workspaceGen?: unknown }[]) : null;
    if (!envKeys) return bad("Invalid keys");
    for (const k of envKeys) {
      if (typeof k.environment !== "string" || !isWrappedKey(k.adminWrapped) || k.workspaceGen !== target.keyGen) {
        return bad("Invalid keys");
      }
      if (k.environment !== "" && normalizeEnvironment(k.environment) !== k.environment) return bad("Invalid keys");
      if (envKeyIds.has(k.environment)) return bad("Invalid keys");
      envKeyIds.set(k.environment, crypto.randomUUID());
    }
    if ([...labels].some((l) => !envKeyIds.has(l)) || envKeyIds.size !== labels.size) {
      return bad("Every environment in the project needs a key", 400);
    }
  } else if (body.envKeys !== undefined && !(Array.isArray(body.envKeys) && body.envKeys.length === 0)) {
    return bad("A personal workspace takes no keys");
  }

  for (const v of versions) {
    if (typeof v.id !== "string" || !versionEnv.has(v.id) || !isWrappedKey(v.blob)) return bad("Invalid versions");
    if (target.isTeam ? v.keyGen !== 1 : v.keyGen !== undefined && v.keyGen !== null) return bad("Invalid versions");
  }

  // The swap, in one batch, which first re-checks that the project still has
  // exactly the versions and files read above.
  const projectVersions = "SELECT v.id FROM env_versions v JOIN env_files f ON f.id = v.env_file_id WHERE f.project_id = ?1";
  const fileStates = "SELECT json_array(id, name, environment) AS state FROM env_files WHERE project_id = ?1";
  statements.push(
    unchangedGuard(
      c.env.DB,
      `(SELECT count(*) FROM (${projectVersions})) <> ?3
       OR EXISTS (SELECT 1 FROM (${projectVersions}) WHERE id NOT IN (SELECT value FROM json_each(?2)))
       OR (SELECT count(*) FROM (${fileStates})) <> ?5
       OR EXISTS (SELECT 1 FROM (${fileStates}) WHERE state NOT IN (SELECT value FROM json_each(?4)))`,
      projectId,
      JSON.stringify(stored.results.map((v) => v.id)),
      stored.results.length,
      JSON.stringify(files.map((f) => f.state)),
      files.length,
    ),
    c.env.DB.prepare("DELETE FROM env_keys WHERE project_id = ?").bind(projectId),
    c.env.DB.prepare("DELETE FROM env_grants WHERE project_id = ?").bind(projectId),
    c.env.DB.prepare("UPDATE projects SET workspace_id = ? WHERE id = ?").bind(target.workspaceId, projectId),
  );
  if (target.isTeam) {
    const relabelled = files
      .filter((f) => f.environment !== environmentOf.get(f.id))
      .map((f) => ({ id: f.id, environment: environmentOf.get(f.id) }));
    if (relabelled.length) {
      statements.push(
        c.env.DB.prepare(
          `UPDATE env_files SET environment = j.value ->> 'environment'
           FROM json_each(?1) AS j WHERE env_files.id = j.value ->> 'id'`,
        ).bind(JSON.stringify(relabelled)),
      );
    }
    for (const k of body.envKeys as { environment: string; adminWrapped: unknown }[]) {
      const id = envKeyIds.get(k.environment)!;
      statements.push(
        c.env.DB.prepare("INSERT INTO env_keys (id, project_id, environment, gen, created_at) VALUES (?, ?, ?, 1, ?)").bind(id, projectId, k.environment, now),
        c.env.DB.prepare(
          "INSERT INTO env_key_gens (env_key_id, gen, workspace_gen, admin_wrapped, prev_wrapped, created_at) VALUES (?, 1, ?, ?, NULL, ?)",
        ).bind(id, target.keyGen, JSON.stringify(k.adminWrapped), now),
      );
    }
    // Members on presets get the project's environments as their preset
    // says; the wraps follow from an admin's browser, as for any new key.
    const presetMembers = await c.env.DB.prepare(
      "SELECT user_id, preset FROM workspace_members WHERE workspace_id = ? AND role = 'member' AND preset IN ('developer', 'read')",
    )
      .bind(target.workspaceId)
      .all<{ user_id: string; preset: Exclude<MemberPreset, "admin" | "custom"> }>();
    for (const m of presetMembers.results) {
      for (const label of labels) {
        const access = presetAccess(m.preset, label);
        if (access === "none") continue;
        statements.push(
          c.env.DB.prepare(
            `INSERT INTO env_grants (workspace_id, user_id, project_id, environment, access, wrapped_key, key_gen, created_at)
             VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)`,
          ).bind(target.workspaceId, m.user_id, projectId, label, access, now),
        );
      }
    }
  }
  for (const v of versions as { id: string; blob: unknown }[]) {
    const scope = target.isTeam ? envKeyIds.get(versionEnv.get(v.id)!)! : null;
    statements.push(
      // Guarded on the project, so a version id from elsewhere changes nothing.
      c.env.DB.prepare(
        `UPDATE env_versions SET blob = ?, key_scope = ?, key_gen = ?
         WHERE id = ? AND env_file_id IN (SELECT id FROM env_files WHERE project_id = ?)`,
      ).bind(JSON.stringify(v.blob), scope, scope ? 1 : null, v.id, projectId),
    );
  }
  const detail = { projectId, name: project.name, from: project.workspace_id, to: target.workspaceId };
  if (source.isTeam) statements.push(logEvent(c.env.DB, source.workspaceId, userId, "project.moved_out", detail));
  if (target.isTeam) statements.push(logEvent(c.env.DB, target.workspaceId, userId, "project.moved_in", detail));

  const done = await c.env.DB.batch(statements).then(
    () => true,
    (err: unknown) => {
      if (isUnchangedGuard(err)) return false;
      throw err;
    },
  );
  if (!done) return bad(changed, 409);
  return c.json({ ok: true, workspaceId: target.workspaceId });
});
