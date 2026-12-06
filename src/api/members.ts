import { Hono, type Context } from "hono";
import type { AuthVariables } from "./middleware.ts";
import { bytesToBase64, bytesToBase64Url, utf8ToBytes } from "../shared/encoding.ts";
import { isWrappedKey, type TeamMember, type TeamMembersResponse, type PendingWraps } from "../shared/api-types.ts";
import { isPersonWrap, type PersonWrap } from "../shared/team-keys.ts";
import {
  canManage,
  isAdmin,
  isCustomGrantList,
  isValidRolePreset,
  MEMBER_PRESETS,
  presetAccess,
  type CustomGrant,
  type MemberPreset,
  type TeamRole,
} from "../shared/team-roles.ts";
import {
  browserOnly,
  isUnchangedGuard,
  logEvent,
  teamsDisabled,
  unchangedGuard,
  workspaceAccess,
  type WorkspaceAccess,
} from "./team-access.ts";
import { requestCtx, sendMailLater } from "./mail.ts";
import { accessGivenMails, inviteMails, joinedMails, leftMails } from "./team-mail.ts";

// Who is in a team and what they can open: invites, roles and presets,
// removal, the wraps that make access real, rotation, and the activity log.
// Design: docs/SHARING_DESIGN.md sections 7 to 10.
//
// The server decides access (metadata) and stores wraps (ciphertext) but can
// make neither key nor wrap: every wrap names its sender's fingerprint, which
// must be the caller's own key. Every change to who can open what is
// browser-only, so an agent holding a CLI token can never widen access.
export const members = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

type Ctx = Context<{ Bindings: Env; Variables: AuthVariables }>;

const INVITE_DAYS = 7;
const MAX_INVITES_PER_REQUEST = 20;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const notFound = (c: Ctx) => c.json({ ok: false, error: "Not found" }, 404);

async function sha256Base64(text: string): Promise<string> {
  return bytesToBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8ToBytes(text))));
}

async function team(c: Ctx): Promise<WorkspaceAccess | null> {
  const ws = await workspaceAccess(c.env.DB, c.get("user").id, c.req.param("id")!);
  return ws?.isTeam ? ws : null;
}

async function callerFingerprint(db: D1Database, userId: string): Promise<string | null> {
  const row = await db.prepare("SELECT fingerprint FROM user_keys WHERE user_id = ?").bind(userId).first<{ fingerprint: string }>();
  return row?.fingerprint ?? null;
}

// --- grants: what a member's role and preset give them --------------------

interface GrantRow {
  project_id: string;
  environment: string;
  access: "read" | "write";
  wrapped_key: string | null;
}

const grantKey = (projectId: string, environment: string) => `${projectId}\n${environment}`;

/**
 * The grants a member should have: none for admins (the workspace key reaches
 * everything), the explicit list for custom, and for developer and read one
 * per environment key that exists in the team.
 */
async function targetGrants(
  db: D1Database,
  workspaceId: string,
  role: TeamRole,
  preset: MemberPreset,
  custom: readonly CustomGrant[],
): Promise<Map<string, CustomGrant>> {
  const target = new Map<string, CustomGrant>();
  if (isAdmin(role)) return target;
  if (preset === "custom") {
    for (const g of custom) target.set(grantKey(g.projectId, g.environment), g);
    return target;
  }
  const envKeys = await db
    .prepare("SELECT k.project_id, k.environment FROM env_keys k JOIN projects p ON p.id = k.project_id WHERE p.workspace_id = ?")
    .bind(workspaceId)
    .all<{ project_id: string; environment: string }>();
  for (const k of envKeys.results) {
    const access = presetAccess(preset === "admin" ? "read" : preset, k.environment);
    if (access !== "none") target.set(grantKey(k.project_id, k.environment), { projectId: k.project_id, environment: k.environment, access });
  }
  return target;
}

/**
 * Statements that bring a member's grants to `target`, and the environment
 * keys they lose and so must be rotated. A grant that never got a wrap was
 * never usable, so losing it rotates nothing.
 */
async function syncGrants(
  db: D1Database,
  workspaceId: string,
  userId: string,
  target: Map<string, CustomGrant>,
): Promise<{ statements: D1PreparedStatement[]; lost: { projectId: string; environment: string }[] }> {
  const current = await db
    .prepare("SELECT project_id, environment, access, wrapped_key FROM env_grants WHERE workspace_id = ? AND user_id = ?")
    .bind(workspaceId, userId)
    .all<GrantRow>();
  const statements: D1PreparedStatement[] = [];
  const lost: { projectId: string; environment: string }[] = [];
  const now = new Date().toISOString();
  const seen = new Set<string>();
  for (const row of current.results) {
    const key = grantKey(row.project_id, row.environment);
    seen.add(key);
    const want = target.get(key);
    if (!want) {
      statements.push(
        db.prepare("DELETE FROM env_grants WHERE user_id = ? AND project_id = ? AND environment = ?").bind(userId, row.project_id, row.environment),
      );
      if (row.wrapped_key) lost.push({ projectId: row.project_id, environment: row.environment });
    } else if (want.access !== row.access) {
      statements.push(
        db
          .prepare("UPDATE env_grants SET access = ? WHERE user_id = ? AND project_id = ? AND environment = ?")
          .bind(want.access, userId, row.project_id, row.environment),
      );
    }
  }
  for (const [key, g] of target) {
    if (seen.has(key)) continue;
    statements.push(
      db
        .prepare(
          `INSERT INTO env_grants (workspace_id, user_id, project_id, environment, access, wrapped_key, key_gen, created_at)
           VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)`,
        )
        .bind(workspaceId, userId, g.projectId, g.environment, g.access, now),
    );
  }
  return { statements, lost };
}

function markEnvKeysDue(db: D1Database, keys: readonly { projectId: string; environment: string }[]): D1PreparedStatement[] {
  return keys.map((k) =>
    db.prepare("UPDATE env_keys SET rotation_due = 1 WHERE project_id = ? AND environment = ?").bind(k.projectId, k.environment),
  );
}

/** Custom grants may only name projects in this team. */
async function grantsInTeam(db: D1Database, workspaceId: string, grants: readonly CustomGrant[]): Promise<boolean> {
  if (grants.length === 0) return true;
  const projects = await db.prepare("SELECT id FROM projects WHERE workspace_id = ?").bind(workspaceId).all<{ id: string }>();
  const ids = new Set(projects.results.map((p) => p.id));
  return grants.every((g) => ids.has(g.projectId));
}

// --- members -----------------------------------------------------------------

members.get("/workspaces/:id/members", async (c) => {
  const ws = await team(c);
  if (!ws) return notFound(c);
  const rows = await c.env.DB.prepare(
    `SELECT m.user_id, m.role, m.preset, m.wrapped_key IS NOT NULL AND m.key_gen = w.key_gen AS has_key,
            u.name, u.email, k.fingerprint, k.public_jwk
     FROM workspace_members m
     JOIN workspaces w ON w.id = m.workspace_id
     JOIN user u ON u.id = m.user_id
     LEFT JOIN user_keys k ON k.user_id = m.user_id
     WHERE m.workspace_id = ? ORDER BY m.created_at`,
  )
    .bind(ws.workspaceId)
    .all<{ user_id: string; role: TeamRole; preset: MemberPreset; has_key: number; name: string; email: string; fingerprint: string | null; public_jwk: string | null }>();

  const admin = isAdmin(ws.role);
  const grants = admin
    ? await c.env.DB.prepare(
        "SELECT user_id, project_id, environment, access, wrapped_key IS NOT NULL AS wrapped FROM env_grants WHERE workspace_id = ?",
      )
        .bind(ws.workspaceId)
        .all<{ user_id: string; project_id: string; environment: string; access: "read" | "write"; wrapped: number }>()
    : null;

  const list: TeamMember[] = rows.results.map((r) => ({
    userId: r.user_id,
    name: r.name,
    email: r.email,
    role: r.role,
    preset: r.preset,
    fingerprint: r.fingerprint,
    ...(admin
      ? {
          publicJwk: r.public_jwk ? JSON.parse(r.public_jwk) : null,
          grants: grants!.results
            .filter((g) => g.user_id === r.user_id)
            .map((g) => ({ projectId: g.project_id, environment: g.environment, access: g.access, ready: !!g.wrapped })),
          ready: isAdmin(r.role) ? !!r.has_key : undefined,
        }
      : {}),
  }));

  const invites = admin
    ? (
        await c.env.DB.prepare(
          `SELECT id, email, role, preset, expires_at, created_at FROM workspace_invites
           WHERE workspace_id = ? AND accepted_by IS NULL AND expires_at > ? ORDER BY created_at`,
        )
          .bind(ws.workspaceId, new Date().toISOString())
          .all<{ id: string; email: string; role: "admin" | "member"; preset: MemberPreset; expires_at: string; created_at: string }>()
      ).results.map((i) => ({ id: i.id, email: i.email, role: i.role, preset: i.preset, expiresAt: i.expires_at, createdAt: i.created_at }))
    : undefined;

  return c.json({ role: ws.role, members: list, ...(invites ? { invites } : {}) } satisfies TeamMembersResponse);
});

members.patch("/workspaces/:id/members/:userId", async (c) => {
  const blocked = browserOnly(c);
  if (blocked) return blocked;
  const ws = await team(c);
  if (!ws) return notFound(c);
  const targetId = c.req.param("userId");
  const target = await c.env.DB.prepare("SELECT role, preset FROM workspace_members WHERE workspace_id = ? AND user_id = ?")
    .bind(ws.workspaceId, targetId)
    .first<{ role: TeamRole; preset: MemberPreset }>();
  if (!target) return notFound(c);
  if (!canManage(ws.role, target.role)) return c.json({ ok: false, error: "You cannot change this person" }, 403);

  const body = (await c.req.json().catch(() => null)) as { role?: unknown; preset?: unknown; grants?: unknown } | null;
  if (!body) return c.json({ ok: false, error: "Invalid payload" }, 400);
  const role = (body.role ?? target.role) as TeamRole;
  const preset = (body.preset ?? (body.role === "admin" ? "admin" : body.role === "member" && target.preset === "admin" ? "developer" : target.preset)) as MemberPreset;
  if (role !== "admin" && role !== "member") return c.json({ ok: false, error: "Invalid role" }, 400);
  if (!MEMBER_PRESETS.includes(preset) || !isValidRolePreset(role, preset)) {
    return c.json({ ok: false, error: "Invalid preset for that role" }, 400);
  }
  if (role === "admin" && ws.role !== "owner") return c.json({ ok: false, error: "Only the owner makes admins" }, 403);
  // A custom member's grants stay as they are unless new ones are given.
  const custom =
    preset !== "custom"
      ? []
      : body.grants !== undefined
        ? body.grants
        : (
            await c.env.DB.prepare("SELECT project_id, environment, access FROM env_grants WHERE workspace_id = ? AND user_id = ?")
              .bind(ws.workspaceId, targetId)
              .all<{ project_id: string; environment: string; access: "read" | "write" }>()
          ).results.map((g) => ({ projectId: g.project_id, environment: g.environment, access: g.access }));
  if (!isCustomGrantList(custom) || !(await grantsInTeam(c.env.DB, ws.workspaceId, custom))) {
    return c.json({ ok: false, error: "Invalid grants" }, 400);
  }

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare("UPDATE workspace_members SET role = ?, preset = ? WHERE workspace_id = ? AND user_id = ?").bind(
      role,
      preset,
      ws.workspaceId,
      targetId,
    ),
  ];
  const { statements: grantStatements, lost } = await syncGrants(
    c.env.DB,
    ws.workspaceId,
    targetId,
    await targetGrants(c.env.DB, ws.workspaceId, role, preset, custom),
  );
  statements.push(...grantStatements);

  // An admin who stops being one held the workspace key, and through it every
  // environment: everything rotates. Otherwise, exactly what was lost.
  const demoted = isAdmin(target.role) && !isAdmin(role);
  if (demoted) {
    statements.push(
      c.env.DB.prepare("UPDATE workspace_members SET wrapped_key = NULL, key_gen = NULL WHERE workspace_id = ? AND user_id = ?").bind(
        ws.workspaceId,
        targetId,
      ),
      c.env.DB.prepare("UPDATE workspaces SET rotation_due = 1 WHERE id = ?").bind(ws.workspaceId),
    );
  } else if (!isAdmin(role)) {
    // A promotion loses nothing: an admin reaches every environment through
    // the workspace key, so the grants it drops need no rotation.
    statements.push(...markEnvKeysDue(c.env.DB, lost));
  }
  statements.push(logEvent(c.env.DB, ws.workspaceId, c.get("user").id, "member.changed", { userId: targetId, role, preset }));
  await c.env.DB.batch(statements);
  const promoted = isAdmin(role);
  return c.json({ ok: true, rotate: { workspace: demoted, envKeys: demoted || promoted ? [] : lost } });
});

members.delete("/workspaces/:id/members/:userId", async (c) => {
  const blocked = browserOnly(c);
  if (blocked) return blocked;
  const ws = await team(c);
  if (!ws) return notFound(c);
  const targetId = c.req.param("userId");
  const self = targetId === c.get("user").id;
  const target = await c.env.DB.prepare("SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?")
    .bind(ws.workspaceId, targetId)
    .first<{ role: TeamRole }>();
  if (!target) return notFound(c);
  if (target.role === "owner") return c.json({ ok: false, error: "The owner cannot leave or be removed" }, 409);
  if (!self && !canManage(ws.role, target.role)) return c.json({ ok: false, error: "You cannot remove this person" }, 403);

  const wasAdmin = isAdmin(target.role);
  const held = wasAdmin
    ? []
    : (
        await c.env.DB.prepare(
          "SELECT project_id, environment FROM env_grants WHERE workspace_id = ? AND user_id = ? AND wrapped_key IS NOT NULL",
        )
          .bind(ws.workspaceId, targetId)
          .all<{ project_id: string; environment: string }>()
      ).results.map((r) => ({ projectId: r.project_id, environment: r.environment }));

  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ?").bind(ws.workspaceId, targetId),
    // Open invites for them, and the ones they sent, go too: a leftover link
    // must not bring them, or anyone they invited, in after this.
    c.env.DB.prepare(
      `DELETE FROM workspace_invites WHERE workspace_id = ?1 AND accepted_by IS NULL
         AND (invited_by = ?2 OR email = (SELECT lower(email) FROM user WHERE id = ?2))`,
    ).bind(ws.workspaceId, targetId),
    ...(wasAdmin ? [c.env.DB.prepare("UPDATE workspaces SET rotation_due = 1 WHERE id = ?").bind(ws.workspaceId)] : []),
    ...markEnvKeysDue(c.env.DB, held),
    logEvent(c.env.DB, ws.workspaceId, c.get("user").id, self ? "member.left" : "member.removed", { userId: targetId }),
  ]);
  await sendMailLater(
    requestCtx(c),
    c.env,
    await leftMails(c.env, {
      teamId: ws.workspaceId,
      userId: targetId,
      actorId: c.get("user").id,
      how: self ? "left" : "removed",
      wasAdmin,
      held: held.map((h) => ({ environment: h.environment })),
    }),
  );
  return c.json({ ok: true, rotate: { workspace: wasAdmin, envKeys: held } });
});

// --- invites -------------------------------------------------------------------

members.post("/workspaces/:id/invites", async (c) => {
  const blocked = browserOnly(c) ?? teamsDisabled(c);
  if (blocked) return blocked;
  const ws = await team(c);
  if (!ws) return notFound(c);
  if (!isAdmin(ws.role)) return c.json({ ok: false, error: "Ask a team admin to invite people" }, 403);

  const body = (await c.req.json().catch(() => null)) as { emails?: unknown; role?: unknown; preset?: unknown; grants?: unknown } | null;
  const role = body?.role;
  const preset = body?.preset;
  if (
    !body ||
    !Array.isArray(body.emails) ||
    body.emails.length === 0 ||
    body.emails.length > MAX_INVITES_PER_REQUEST ||
    (role !== "admin" && role !== "member") ||
    typeof preset !== "string" ||
    !MEMBER_PRESETS.includes(preset as MemberPreset) ||
    !isValidRolePreset(role, preset as MemberPreset)
  ) {
    return c.json({ ok: false, error: "Invalid invite" }, 400);
  }
  if (role === "admin" && ws.role !== "owner") return c.json({ ok: false, error: "Only the owner invites admins" }, 403);
  const emails = body.emails.map((e) => (typeof e === "string" ? e.trim().toLowerCase() : ""));
  if (emails.some((e) => !EMAIL.test(e) || e.length > 254) || new Set(emails).size !== emails.length) {
    return c.json({ ok: false, error: "Invalid email" }, 400);
  }
  const grants = preset === "custom" ? body.grants ?? [] : null;
  if (grants !== null && (!isCustomGrantList(grants) || !(await grantsInTeam(c.env.DB, ws.workspaceId, grants)))) {
    return c.json({ ok: false, error: "Invalid grants" }, 400);
  }


  const already = await c.env.DB.prepare(
    "SELECT lower(u.email) AS email FROM workspace_members m JOIN user u ON u.id = m.user_id WHERE m.workspace_id = ?",
  )
    .bind(ws.workspaceId)
    .all<{ email: string }>();
  const memberEmails = new Set(already.results.map((r) => r.email));

  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * 86_400_000).toISOString();
  const created: { id: string; email: string; token: string }[] = [];
  const skipped: string[] = [];
  const statements: D1PreparedStatement[] = [];
  for (const email of emails) {
    if (memberEmails.has(email)) {
      skipped.push(email);
      continue;
    }
    const token = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const id = crypto.randomUUID();
    created.push({ id, email, token });
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO workspace_invites (id, workspace_id, email, role, preset, grants, token_hash, invited_by, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, ws.workspaceId, email, role, preset, grants ? JSON.stringify(grants) : null, await sha256Base64(token), c.get("user").id, expiresAt, now.toISOString()),
      logEvent(c.env.DB, ws.workspaceId, c.get("user").id, "invite.created", { email, role, preset }),
    );
  }
  if (statements.length) await c.env.DB.batch(statements);
  // Each invitee is emailed their link; the tokens are also returned once,
  // for the inviter to copy, and only their hashes are kept.
  if (created.length) {
    await sendMailLater(
      requestCtx(c),
      c.env,
      await inviteMails(c.env, { teamId: ws.workspaceId, inviterId: c.get("user").id, role, preset: preset as MemberPreset, invites: created, days: INVITE_DAYS }),
    );
  }
  return c.json({ invites: created, skipped, expiresAt }, 201);
});

members.delete("/workspaces/:id/invites/:inviteId", async (c) => {
  const blocked = browserOnly(c);
  if (blocked) return blocked;
  const ws = await team(c);
  if (!ws || !isAdmin(ws.role)) return notFound(c);
  const res = await c.env.DB.prepare("DELETE FROM workspace_invites WHERE id = ? AND workspace_id = ? AND accepted_by IS NULL")
    .bind(c.req.param("inviteId"), ws.workspaceId)
    .run();
  if (res.meta.changes === 0) return notFound(c);
  return c.json({ ok: true });
});

interface InviteRow {
  id: string;
  workspace_id: string;
  email: string;
  role: "admin" | "member";
  preset: MemberPreset;
  grants: string | null;
  accepted_by: string | null;
  expires_at: string;
  workspace_name: string;
  inviter_name: string;
}

async function inviteForToken(db: D1Database, token: string, acceptedBy?: string): Promise<InviteRow | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const row = await db
    .prepare(
      `SELECT i.id, i.workspace_id, i.email, i.role, i.preset, i.grants, i.accepted_by, i.expires_at,
              w.name AS workspace_name, u.name AS inviter_name
       FROM workspace_invites i
       JOIN workspaces w ON w.id = i.workspace_id
       JOIN user u ON u.id = i.invited_by
       WHERE i.token_hash = ?`,
    )
    .bind(await sha256Base64(token))
    .first<InviteRow>();
  // An invite this same person already accepted is still theirs to look up:
  // that is a retry whose first answer was lost, not someone else's link.
  if (row && acceptedBy && row.accepted_by === acceptedBy) return row;
  if (!row || row.accepted_by || row.expires_at <= new Date().toISOString()) return null;
  return row;
}

members.get("/invites/:token", async (c) => {
  const blocked = browserOnly(c);
  if (blocked) return blocked;
  const invite = await inviteForToken(c.env.DB, c.req.param("token"));
  if (!invite) return c.json({ ok: false, error: "This invite has expired or was already used" }, 404);
  return c.json({
    workspaceName: invite.workspace_name,
    inviterName: invite.inviter_name,
    role: invite.role,
    preset: invite.preset,
    emailMatches: invite.email === c.get("user").email.toLowerCase(),
  });
});

members.post("/invites/:token/accept", async (c) => {
  const blocked = browserOnly(c) ?? teamsDisabled(c);
  if (blocked) return blocked;
  const user = c.get("user");
  const invite = await inviteForToken(c.env.DB, c.req.param("token"), user.id);
  if (!invite) return c.json({ ok: false, error: "This invite has expired or was already used" }, 404);
  // Accepted already, by this person: the first answer never arrived. They are in.
  if (invite.accepted_by === user.id && (await workspaceAccess(c.env.DB, user.id, invite.workspace_id))) {
    return c.json({ ok: true, workspaceId: invite.workspace_id });
  }
  if (invite.email !== user.email.toLowerCase()) {
    return c.json({ ok: false, error: `This invite is for ${invite.email}. Sign in with that address to accept it.` }, 403);
  }
  if (await workspaceAccess(c.env.DB, user.id, invite.workspace_id)) {
    return c.json({ ok: false, error: "You are already in this team" }, 409);
  }
  // The invite is bound to an email; only an address the account has proved
  // it owns can claim it.
  const verified = await c.env.DB.prepare("SELECT emailVerified AS v FROM user WHERE id = ?").bind(user.id).first<{ v: number }>();
  if (!verified?.v) return c.json({ ok: false, error: "Verify your email address before joining a team" }, 403);

  // Custom grants name projects; one deleted since the invite is dropped.
  const custom = (invite.grants ? (JSON.parse(invite.grants) as CustomGrant[]) : []).filter(Boolean);
  const live = new Set(
    (await c.env.DB.prepare("SELECT id FROM projects WHERE workspace_id = ?").bind(invite.workspace_id).all<{ id: string }>()).results.map((p) => p.id),
  );
  const role: TeamRole = invite.role;
  const target = await targetGrants(c.env.DB, invite.workspace_id, role, invite.preset, custom.filter((g) => live.has(g.projectId)));
  const now = new Date().toISOString();

  // One batch: the invite is claimed and the membership made together, or
  // neither. Each insert is conditioned on this user having claimed the
  // invite in the same batch, so a race for it adds one member at most.
  // The same person accepting twice at once (a double click, two devices)
  // passes that condition in both requests; the loser's insert then hits
  // the membership's primary key and its whole batch rolls back, which is
  // the same answer as losing the claim.
  const claimed = "EXISTS (SELECT 1 FROM workspace_invites WHERE id = ?9 AND accepted_by = ?8)";
  const used = () => c.json({ ok: false, error: "This invite was already used" }, 409);
  let results: D1Result[];
  try {
    results = await c.env.DB.batch([
      c.env.DB.prepare("UPDATE workspace_invites SET accepted_by = ? WHERE id = ? AND accepted_by IS NULL").bind(user.id, invite.id),
      c.env.DB.prepare(
        `INSERT INTO workspace_members (workspace_id, user_id, role, preset, wrapped_key, key_gen, created_at)
         SELECT ?1, ?8, ?2, ?3, NULL, NULL, ?4 WHERE ${claimed}`,
      ).bind(invite.workspace_id, role, invite.preset, now, null, null, null, user.id, invite.id),
      ...[...target.values()].map((g) =>
        c.env.DB.prepare(
          `INSERT INTO env_grants (workspace_id, user_id, project_id, environment, access, wrapped_key, key_gen, created_at)
           SELECT ?1, ?8, ?2, ?3, ?4, NULL, NULL, ?5 WHERE ${claimed}
             AND EXISTS (SELECT 1 FROM projects WHERE id = ?2)`,
        ).bind(invite.workspace_id, g.projectId, g.environment, g.access, now, null, null, user.id, invite.id),
      ),
      // Any other open invites for this address to this team are spent too:
      // a leftover link must not let someone back in after they are removed.
      c.env.DB.prepare(
        `DELETE FROM workspace_invites WHERE workspace_id = ? AND email = ? AND accepted_by IS NULL AND id <> ?`,
      ).bind(invite.workspace_id, invite.email, invite.id),
      logEvent(c.env.DB, invite.workspace_id, user.id, "invite.accepted", { email: invite.email, role, preset: invite.preset }),
    ]);
  } catch (e) {
    if (e instanceof Error && /UNIQUE constraint failed/.test(e.message)) return used();
    throw e;
  }
  if (results[0]!.meta.changes === 0) return used();
  await sendMailLater(requestCtx(c), c.env, await joinedMails(c.env, { teamId: invite.workspace_id, userId: user.id, role, preset: invite.preset }));
  return c.json({ ok: true, workspaceId: invite.workspace_id });
});

// --- wraps: what an admin's client fills in ---------------------------------

// Everything an admin's client should wrap now: admins without the current
// workspace key, and grants without the current environment key, for people
// who have a sharing key to wrap to. Plus what is due for rotation.
members.get("/workspaces/:id/pending", async (c) => {
  const blocked = browserOnly(c);
  if (blocked) return blocked;
  const ws = await team(c);
  if (!ws || !isAdmin(ws.role)) return notFound(c);
  const [admins, grants, due, envDue] = await Promise.all([
    c.env.DB.prepare(
      `SELECT m.user_id, u.name, u.email, k.public_jwk, k.fingerprint
       FROM workspace_members m JOIN user u ON u.id = m.user_id JOIN user_keys k ON k.user_id = m.user_id
       JOIN workspaces w ON w.id = m.workspace_id
       WHERE m.workspace_id = ? AND m.role IN ('owner', 'admin') AND (m.wrapped_key IS NULL OR m.key_gen IS NOT w.key_gen)`,
    )
      .bind(ws.workspaceId)
      .all<{ user_id: string; name: string; email: string; public_jwk: string; fingerprint: string }>(),
    c.env.DB.prepare(
      `SELECT g.user_id, u.name, u.email, k.public_jwk, k.fingerprint, g.project_id, g.environment, e.gen
       FROM env_grants g JOIN user u ON u.id = g.user_id JOIN user_keys k ON k.user_id = g.user_id
       JOIN env_keys e ON e.project_id = g.project_id AND e.environment = g.environment
       WHERE g.workspace_id = ? AND (g.wrapped_key IS NULL OR g.key_gen IS NOT e.gen)`,
    )
      .bind(ws.workspaceId)
      .all<{ user_id: string; name: string; email: string; public_jwk: string; fingerprint: string; project_id: string; environment: string; gen: number }>(),
    c.env.DB.prepare("SELECT rotation_due FROM workspaces WHERE id = ?").bind(ws.workspaceId).first<{ rotation_due: number }>(),
    c.env.DB.prepare(
      "SELECT k.project_id, k.environment FROM env_keys k JOIN projects p ON p.id = k.project_id WHERE p.workspace_id = ? AND k.rotation_due = 1",
    )
      .bind(ws.workspaceId)
      .all<{ project_id: string; environment: string }>(),
  ]);
  const person = (r: { user_id: string; name: string; email: string; public_jwk: string; fingerprint: string }) => ({
    userId: r.user_id,
    name: r.name,
    email: r.email,
    publicJwk: JSON.parse(r.public_jwk),
    fingerprint: r.fingerprint,
  });
  return c.json({
    workspaceGen: ws.keyGen!,
    admins: admins.results.map(person),
    grants: grants.results.map((r) => ({ ...person(r), projectId: r.project_id, environment: r.environment, gen: r.gen })),
    rotationDue: {
      workspace: !!due?.rotation_due,
      envKeys: envDue.results.map((r) => ({ projectId: r.project_id, environment: r.environment })),
    },
  } satisfies PendingWraps);
});

/** A wrap the caller may store: made by their own key, for the right generation. */
function validWrap(wrap: unknown, sender: string, gen: number): wrap is PersonWrap {
  return isPersonWrap(wrap) && wrap.sender === sender && wrap.gen === gen;
}

members.put("/workspaces/:id/wraps", async (c) => {
  const blocked = browserOnly(c);
  if (blocked) return blocked;
  const ws = await team(c);
  if (!ws || !isAdmin(ws.role)) return notFound(c);
  const sender = await callerFingerprint(c.env.DB, c.get("user").id);
  if (!sender) return c.json({ ok: false, error: "Set up your sharing key first" }, 409);

  const body = (await c.req.json().catch(() => null)) as {
    workspace?: unknown;
    grants?: unknown;
  } | null;
  const wsWraps = (body?.workspace ?? []) as { userId?: unknown; wrap?: unknown }[];
  const grantWraps = (body?.grants ?? []) as { userId?: unknown; projectId?: unknown; environment?: unknown; wrap?: unknown }[];
  if (!Array.isArray(wsWraps) || !Array.isArray(grantWraps) || wsWraps.length + grantWraps.length > 2000) {
    return c.json({ ok: false, error: "Invalid payload" }, 400);
  }

  const statements: D1PreparedStatement[] = [];
  for (const w of wsWraps) {
    if (typeof w.userId !== "string" || !validWrap(w.wrap, sender, ws.keyGen!)) return c.json({ ok: false, error: "Invalid wrap" }, 400);
    const m = await c.env.DB.prepare("SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?")
      .bind(ws.workspaceId, w.userId)
      .first<{ role: TeamRole }>();
    if (!m || !isAdmin(m.role)) return c.json({ ok: false, error: "Only admins receive the workspace key" }, 400);
    statements.push(
      c.env.DB.prepare("UPDATE workspace_members SET wrapped_key = ?, key_gen = ? WHERE workspace_id = ? AND user_id = ?").bind(
        JSON.stringify(w.wrap),
        ws.keyGen,
        ws.workspaceId,
        w.userId,
      ),
    );
  }
  // Members getting their first key in this team, and for which
  // environments, so they can be told they can open them now.
  const firstAccess = new Map<string, Set<string>>();
  const hadAccess = new Set(
    (
      await c.env.DB.prepare("SELECT DISTINCT user_id FROM env_grants WHERE workspace_id = ? AND wrapped_key IS NOT NULL")
        .bind(ws.workspaceId)
        .all<{ user_id: string }>()
    ).results.map((r) => r.user_id),
  );
  for (const g of grantWraps) {
    if (typeof g.userId !== "string" || typeof g.projectId !== "string" || typeof g.environment !== "string") {
      return c.json({ ok: false, error: "Invalid wrap" }, 400);
    }
    if (!hadAccess.has(g.userId)) {
      if (!firstAccess.has(g.userId)) firstAccess.set(g.userId, new Set());
      firstAccess.get(g.userId)!.add(g.environment);
    }
    const row = await c.env.DB.prepare(
      `SELECT e.gen FROM env_grants gr
       JOIN env_keys e ON e.project_id = gr.project_id AND e.environment = gr.environment
       WHERE gr.workspace_id = ? AND gr.user_id = ? AND gr.project_id = ? AND gr.environment = ?`,
    )
      .bind(ws.workspaceId, g.userId, g.projectId, g.environment)
      .first<{ gen: number }>();
    if (!row) return c.json({ ok: false, error: "No such grant" }, 400);
    if (!validWrap(g.wrap, sender, row.gen)) return c.json({ ok: false, error: "Invalid wrap" }, 400);
    statements.push(
      c.env.DB.prepare(
        "UPDATE env_grants SET wrapped_key = ?, key_gen = ? WHERE user_id = ? AND project_id = ? AND environment = ?",
      ).bind(JSON.stringify(g.wrap), row.gen, g.userId, g.projectId, g.environment),
    );
  }
  if (statements.length) await c.env.DB.batch(statements);
  await sendMailLater(
    requestCtx(c),
    c.env,
    await accessGivenMails(c.env, { teamId: ws.workspaceId, adminId: c.get("user").id, environments: firstAccess }),
  );
  return c.json({ ok: true, stored: statements.length });
});

// --- rotation ------------------------------------------------------------------

interface RotationBody {
  workspace?: { gen?: unknown; wraps?: unknown };
  envKeys?: unknown;
}

// One atomic rotation, built by an admin's client with planRotation
// (src/shared/team-keys.ts): optionally a new workspace key, and the next
// generation of each listed environment key. A rotation must cover whatever
// is due: everything when the workspace key rotates, and every environment
// key flagged since the last one.
members.post("/workspaces/:id/rotate", async (c) => {
  const blocked = browserOnly(c);
  if (blocked) return blocked;
  const ws = await team(c);
  if (!ws || !isAdmin(ws.role)) return notFound(c);
  const sender = await callerFingerprint(c.env.DB, c.get("user").id);
  if (!sender) return c.json({ ok: false, error: "Set up your sharing key first" }, 409);
  const body = (await c.req.json().catch(() => null)) as RotationBody | null;
  if (!body || !Array.isArray(body.envKeys ?? [])) return c.json({ ok: false, error: "Invalid rotation" }, 400);
  const bad = (error: string) => c.json({ ok: false, error }, 400);

  const db = c.env.DB;
  const state = await db.prepare("SELECT key_gen, rotation_due FROM workspaces WHERE id = ?").bind(ws.workspaceId).first<{ key_gen: number; rotation_due: number }>();
  const workspaceEnvKeys = "SELECT k.id, k.gen FROM env_keys k JOIN projects p ON p.id = k.project_id WHERE p.workspace_id = ?1";
  const envKeys = await db
    .prepare(
      "SELECT k.id, k.project_id, k.environment, k.gen, k.rotation_due FROM env_keys k JOIN projects p ON p.id = k.project_id WHERE p.workspace_id = ?",
    )
    .bind(ws.workspaceId)
    .all<{ id: string; project_id: string; environment: string; gen: number; rotation_due: number }>();
  const byScope = new Map(envKeys.results.map((k) => [grantKey(k.project_id, k.environment), k]));

  const statements: D1PreparedStatement[] = [];
  const now = new Date().toISOString();
  let workspaceGen = state!.key_gen;

  if (body.workspace) {
    const gen = body.workspace.gen;
    const wraps = body.workspace.wraps;
    if (gen !== state!.key_gen + 1 || !Array.isArray(wraps)) return bad("Invalid workspace key");
    const admins = await db
      .prepare("SELECT user_id FROM workspace_members WHERE workspace_id = ? AND role IN ('owner', 'admin')")
      .bind(ws.workspaceId)
      .all<{ user_id: string }>();
    const adminIds = new Set(admins.results.map((a) => a.user_id));
    const wrapped = new Set<string>();
    for (const w of wraps as { userId?: unknown; wrap?: unknown }[]) {
      if (typeof w.userId !== "string" || !adminIds.has(w.userId) || wrapped.has(w.userId) || !validWrap(w.wrap, sender, gen)) {
        return bad("Invalid workspace key wrap");
      }
      wrapped.add(w.userId);
    }
    if (!wrapped.has(c.get("user").id)) return bad("Wrap the new workspace key to yourself too");
    workspaceGen = gen;
    // Two admins rotating at once: the second insert of this deterministic
    // event id fails the whole batch, so only one new generation lands.
    statements.push(
      db
        .prepare("INSERT INTO workspace_events (id, workspace_id, actor_id, kind, detail, created_at) VALUES (?, ?, ?, 'keys.workspace', ?, ?)")
        .bind(`workspace-key:${ws.workspaceId}:${gen}`, ws.workspaceId, c.get("user").id, JSON.stringify({ gen }), now),
      db.prepare("UPDATE workspaces SET key_gen = ?, rotation_due = 0 WHERE id = ?").bind(gen, ws.workspaceId),
      db.prepare("UPDATE workspace_members SET wrapped_key = NULL, key_gen = NULL WHERE workspace_id = ?").bind(ws.workspaceId),
      ...(wraps as { userId: string; wrap: PersonWrap }[]).map((w) =>
        db.prepare(
          "UPDATE workspace_members SET wrapped_key = ?, key_gen = ? WHERE workspace_id = ? AND user_id = ? AND role IN ('owner', 'admin')",
        ).bind(
          JSON.stringify(w.wrap),
          gen,
          ws.workspaceId,
          w.userId,
        ),
      ),
      // Every environment key is rewrapped under the new workspace key, so
      // the set read above must still be the whole set when this lands. An
      // environment key another admin creates meanwhile (under the workspace
      // key this retires) fails the rotation, rather than being left under a
      // key no admin can open and a removed admin's old key still covers.
      // Ahead of the environment key updates, which change the generations.
      unchangedGuard(
        db,
        `(SELECT count(*) FROM (${workspaceEnvKeys})) <> ?3
         OR EXISTS (SELECT 1 FROM (${workspaceEnvKeys}) WHERE id || ':' || gen NOT IN (SELECT value FROM json_each(?2)))`,
        ws.workspaceId,
        JSON.stringify(envKeys.results.map((k) => `${k.id}:${k.gen}`)),
        envKeys.results.length,
      ),
    );
  } else if (state!.rotation_due) {
    return c.json({ ok: false, error: "The workspace key has to rotate too", code: "rotation_incomplete" }, 409);
  }

  const covered = new Set<string>();
  for (const raw of body.envKeys as Record<string, unknown>[]) {
    const scope = grantKey(String(raw.projectId), String(raw.environment));
    const current = byScope.get(scope);
    if (!current || covered.has(scope)) return bad("Unknown environment key");
    covered.add(scope);
    if (raw.gen !== current.gen + 1 || raw.workspaceGen !== workspaceGen) return bad("Wrong key generation");
    if (!isWrappedKey(raw.adminWrapped) || !isWrappedKey(raw.prevWrapped)) return bad("Invalid key");
    const grants = Array.isArray(raw.grants) ? (raw.grants as { userId?: unknown; wrap?: unknown }[]) : null;
    if (!grants) return bad("Invalid grants");
    const holders = await db
      .prepare("SELECT user_id FROM env_grants WHERE project_id = ? AND environment = ?")
      .bind(current.project_id, current.environment)
      .all<{ user_id: string }>();
    const holderIds = new Set(holders.results.map((h) => h.user_id));
    for (const g of grants) {
      if (typeof g.userId !== "string" || !holderIds.has(g.userId) || !validWrap(g.wrap, sender, current.gen + 1)) {
        return bad("Invalid grant wrap");
      }
    }
    statements.push(
      db.prepare("INSERT INTO env_key_gens (env_key_id, gen, workspace_gen, admin_wrapped, prev_wrapped, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(
        current.id,
        current.gen + 1,
        workspaceGen,
        JSON.stringify(raw.adminWrapped),
        JSON.stringify(raw.prevWrapped),
        now,
      ),
      db.prepare("UPDATE env_keys SET gen = ?, rotation_due = 0 WHERE id = ?").bind(current.gen + 1, current.id),
      db.prepare("UPDATE env_grants SET wrapped_key = NULL, key_gen = NULL WHERE project_id = ? AND environment = ?").bind(
        current.project_id,
        current.environment,
      ),
      ...(grants as { userId: string; wrap: PersonWrap }[]).map((g) =>
        db.prepare("UPDATE env_grants SET wrapped_key = ?, key_gen = ? WHERE user_id = ? AND project_id = ? AND environment = ?").bind(
          JSON.stringify(g.wrap),
          current.gen + 1,
          g.userId,
          current.project_id,
          current.environment,
        ),
      ),
    );
  }

  const required = body.workspace ? envKeys.results : envKeys.results.filter((k) => k.rotation_due);
  if (required.some((k) => !covered.has(grantKey(k.project_id, k.environment)))) {
    return c.json(
      { ok: false, error: body.workspace ? "Rotating the workspace key rotates every environment key" : "Some keys due for rotation are missing", code: "rotation_incomplete" },
      409,
    );
  }
  if (statements.length === 0) return bad("Nothing to rotate");
  statements.push(logEvent(db, ws.workspaceId, c.get("user").id, "keys.rotated", { workspace: !!body.workspace, envKeys: covered.size }));

  const done = await db.batch(statements).then(
    () => true,
    (err: unknown) => {
      if (isUnchangedGuard(err)) return "changed";
      if (String(err).includes("UNIQUE") || String(err).includes("PRIMARY KEY")) return false;
      throw err;
    },
  );
  if (done === "changed") {
    return c.json({ ok: false, error: "The environment keys changed during the rotation; fetch the keys again", code: "rotation_incomplete" }, 409);
  }
  if (!done) return c.json({ ok: false, error: "Someone else rotated first; fetch the keys again", code: "key_rotated" }, 409);
  return c.json({ ok: true, workspaceGen });
});

// --- activity --------------------------------------------------------------------

members.get("/workspaces/:id/events", async (c) => {
  const blocked = browserOnly(c);
  if (blocked) return blocked;
  const ws = await team(c);
  if (!ws || !isAdmin(ws.role)) return notFound(c);
  const rows = await c.env.DB.prepare(
    `SELECT e.id, e.kind, e.detail, e.created_at, e.actor_id, u.name AS actor_name
     FROM workspace_events e LEFT JOIN user u ON u.id = e.actor_id
     WHERE e.workspace_id = ? ORDER BY e.created_at DESC, e.rowid DESC LIMIT 200`,
  )
    .bind(ws.workspaceId)
    .all<{ id: string; kind: string; detail: string; created_at: string; actor_id: string | null; actor_name: string | null }>();
  return c.json({
    events: rows.results.map((r) => ({
      id: r.id,
      kind: r.kind,
      detail: JSON.parse(r.detail),
      createdAt: r.created_at,
      actor: r.actor_id ? { userId: r.actor_id, name: r.actor_name } : null,
    })),
  });
});
