import { Hono } from "hono";
import type { AuthVariables } from "./middleware.ts";
import {
  isWrappedKey,
  normalizeEnvironment,
  type EnvKeyInfo,
  type WorkspaceKeysResponse,
} from "../shared/api-types.ts";
import type { PersonWrap } from "../shared/team-keys.ts";
import type { WrappedKey } from "../shared/types.ts";
import { isAdminRole, isLegacyClient, teamRole, upgradeRequired, workspaceAccess, logEvent } from "./team-access.ts";
import type { DeviceJwk } from "../shared/device-seal.ts";
import { presetAccess, type MemberPreset } from "../shared/team-roles.ts";

// Team keys: the workspace key wrapped to its owner and admins, and each
// project's environment keys (src/shared/team-keys.ts). All opaque here: a
// wrap opens only with a member's private key, an environment key only with
// the workspace key or a grant. Auth is applied where this is mounted.
export const teams = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

// The keys the caller can open in one team, for unlocking its projects.
// Owners and admins get the workspace key and every environment key's admin
// copy; members get the environment keys they were granted, wrapped to them.
// Both get the chain links to read older versions, and the public keys of
// whoever made their wraps.
teams.get("/workspaces/:id/keys", async (c) => {
  const userId = c.get("user").id;
  const ws = await workspaceAccess(c.env.DB, userId, c.req.param("id"));
  if (!ws?.isTeam) return c.json({ ok: false, error: "Not found" }, 404);
  if (isLegacyClient(c)) return upgradeRequired(c);
  const workspaceId = ws.workspaceId;
  const admin = isAdminRole(ws.role);

  const member = await c.env.DB.prepare(
    "SELECT wrapped_key, key_gen FROM workspace_members WHERE workspace_id = ? AND user_id = ?",
  )
    .bind(workspaceId, userId)
    .first<{ wrapped_key: string | null; key_gen: number | null }>();
  const workspaceWrap =
    admin && member?.wrapped_key && member.key_gen === ws.keyGen
      ? { gen: member.key_gen as number, wrap: JSON.parse(member.wrapped_key) as PersonWrap }
      : null;

  // Admins without the current workspace key cannot open admin copies yet;
  // they see nothing until an admin's client wraps it to them.
  const rows =
    admin && !workspaceWrap
      ? { results: [] }
      : await c.env.DB.prepare(
          `SELECT k.id, k.project_id, k.environment, k.gen AS current_gen,
                  g.gen, g.workspace_gen, g.admin_wrapped, g.prev_wrapped,
                  gr.access, gr.wrapped_key AS grant_wrap, gr.key_gen AS grant_gen
           FROM env_keys k
           JOIN projects p ON p.id = k.project_id
           JOIN env_key_gens g ON g.env_key_id = k.id
           LEFT JOIN env_grants gr ON gr.user_id = ?1 AND gr.project_id = k.project_id AND gr.environment = k.environment
           WHERE p.workspace_id = ?2
             AND (?3 = 1 OR (gr.wrapped_key IS NOT NULL AND gr.key_gen = k.gen))
           ORDER BY k.id, g.gen`,
        )
          .bind(userId, workspaceId, admin ? 1 : 0)
          .all<{
            id: string;
            project_id: string;
            environment: string;
            current_gen: number;
            gen: number;
            workspace_gen: number;
            admin_wrapped: string;
            prev_wrapped: string | null;
            access: "read" | "write" | null;
            grant_wrap: string | null;
            grant_gen: number | null;
          }>();

  const senders = new Set<string>();
  if (workspaceWrap) senders.add(workspaceWrap.wrap.sender);
  const envKeys = new Map<string, EnvKeyInfo>();
  for (const r of rows.results) {
    let info = envKeys.get(r.id);
    if (!info) {
      info = { id: r.id, projectId: r.project_id, environment: r.environment, gen: r.current_gen, gens: [] };
      if (!admin && r.access && r.grant_wrap && r.grant_gen != null) {
        const wrap = JSON.parse(r.grant_wrap) as PersonWrap;
        info.grant = { access: r.access, keyGen: r.grant_gen, wrap };
        senders.add(wrap.sender);
      }
      envKeys.set(r.id, info);
    }
    info.gens.push({
      gen: r.gen,
      workspaceGen: r.workspace_gen,
      adminWrapped: admin ? (JSON.parse(r.admin_wrapped) as WrappedKey) : null,
      prevWrapped: r.prev_wrapped ? (JSON.parse(r.prev_wrapped) as WrappedKey) : null,
    });
  }

  // Senders' public keys come from public_keys, which outlives accounts, so
  // a wrap made by an admin who has since left still opens. senderInfo says
  // who each was and their role here now (null once they are gone), for
  // clients that check a wrap came from someone entitled to make it.
  const senderKeys: Record<string, DeviceJwk> = {};
  const senderInfo: Record<string, { userId: string; role: "owner" | "admin" | "member" | null }> = {};
  for (const fingerprint of senders) {
    const row = await c.env.DB.prepare(
      `SELECT k.public_jwk, k.user_id, m.role FROM public_keys k
       LEFT JOIN workspace_members m ON m.user_id = k.user_id AND m.workspace_id = ?
       WHERE k.fingerprint = ?`,
    )
      .bind(workspaceId, fingerprint)
      .first<{ public_jwk: string; user_id: string; role: "owner" | "admin" | "member" | null }>();
    if (!row) continue;
    senderKeys[fingerprint] = JSON.parse(row.public_jwk) as DeviceJwk;
    senderInfo[fingerprint] = { userId: row.user_id, role: row.role };
  }

  return c.json({
    workspace: workspaceWrap,
    envKeys: [...envKeys.values()],
    senders: senderKeys,
    senderInfo,
  } satisfies WorkspaceKeysResponse);
});

// The first generation of a project's key for one environment, made by an
// owner's or admin's client the first time a file in that environment is
// saved. Later generations only come from a rotation.
teams.post("/projects/:id/env-keys", async (c) => {
  const userId = c.get("user").id;
  const project = await c.env.DB.prepare(
    "SELECT p.id, p.workspace_id, w.key_gen FROM projects p JOIN workspaces w ON w.id = p.workspace_id WHERE p.id = ?",
  )
    .bind(c.req.param("id"))
    .first<{ id: string; workspace_id: string; key_gen: number | null }>();
  const role = project ? await teamRole(c.env.DB, userId, project.workspace_id) : null;
  if (!project || !role) return c.json({ ok: false, error: "Not found" }, 404);
  if (project.key_gen == null) return c.json({ ok: false, error: "Not a team project" }, 400);
  if (isLegacyClient(c)) return upgradeRequired(c);
  if (!isAdminRole(role)) return c.json({ ok: false, error: "Ask a team admin to add this environment", code: "not_admin" }, 403);

  const body = (await c.req.json().catch(() => null)) as {
    environment?: unknown;
    gen?: unknown;
    workspaceGen?: unknown;
    adminWrapped?: unknown;
  } | null;
  if (!body || typeof body.environment !== "string") {
    return c.json({ ok: false, error: "Invalid payload" }, 400);
  }
  // "" is the key for files with no environment label.
  const environment = body.environment === "" ? "" : normalizeEnvironment(body.environment);
  if (environment === null || environment !== body.environment) {
    return c.json({ ok: false, error: "Invalid environment" }, 400);
  }
  if (body.gen !== 1 || !isWrappedKey(body.adminWrapped)) {
    return c.json({ ok: false, error: "Invalid key" }, 400);
  }
  if (body.workspaceGen !== project.key_gen) {
    return c.json({ ok: false, error: "The workspace key changed; fetch it again", code: "key_rotated" }, 409);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  // One batch, so a key row never exists without its first generation. Two
  // admins racing for the same environment: the second hits the unique
  // constraint and the whole batch rolls back.
  // Members on the developer and read presets get this environment as their
  // preset says; custom members already have whatever grants they were
  // given. The wraps follow from an admin's client (members.ts, /pending).
  const presetMembers = await c.env.DB.prepare(
    "SELECT user_id, preset FROM workspace_members WHERE workspace_id = ? AND role = 'member' AND preset IN ('developer', 'read')",
  )
    .bind(project.workspace_id)
    .all<{ user_id: string; preset: Exclude<MemberPreset, "admin" | "custom"> }>();
  const grants = presetMembers.results.flatMap((m) => {
    const access = presetAccess(m.preset, environment);
    return access === "none"
      ? []
      : [
          c.env.DB.prepare(
            `INSERT INTO env_grants (workspace_id, user_id, project_id, environment, access, wrapped_key, key_gen, created_at)
             VALUES (?, ?, ?, ?, ?, NULL, NULL, ?) ON CONFLICT DO NOTHING`,
          ).bind(project.workspace_id, m.user_id, project.id, environment, access, now),
        ];
  });

  const created = await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO env_keys (id, project_id, environment, gen, created_at) VALUES (?, ?, ?, 1, ?)",
    ).bind(id, project.id, environment, now),
    c.env.DB.prepare(
      // Only under the workspace key that is current at write time: a
      // rotation in between makes this insert nothing, and the check below
      // undoes the key row.
      `INSERT INTO env_key_gens (env_key_id, gen, workspace_gen, admin_wrapped, prev_wrapped, created_at)
       SELECT ?1, 1, ?2, ?3, NULL, ?4 WHERE EXISTS (SELECT 1 FROM workspaces WHERE id = ?5 AND key_gen = ?2)`,
    ).bind(id, project.key_gen, JSON.stringify(body.adminWrapped), now, project.workspace_id),
    c.env.DB.prepare(
      "DELETE FROM env_keys WHERE id = ? AND NOT EXISTS (SELECT 1 FROM env_key_gens WHERE env_key_id = ?)",
    ).bind(id, id),
    ...grants,
    logEvent(c.env.DB, project.workspace_id, userId, "env_key.created", { projectId: project.id, environment }),
  ]).then(
    () => true,
    (err: unknown) => {
      if (String(err).includes("UNIQUE")) return false;
      throw err;
    },
  );
  if (!created) {
    return c.json({ ok: false, error: "This environment already has a key", code: "env_key_exists" }, 409);
  }
  const kept = await c.env.DB.prepare("SELECT 1 FROM env_keys WHERE id = ?").bind(id).first();
  if (!kept) {
    return c.json({ ok: false, error: "The workspace key changed; fetch it again", code: "key_rotated" }, 409);
  }
  return c.json({ id, environment, gen: 1 }, 201);
});
