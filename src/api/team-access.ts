import type { Context } from "hono";
import type { AuthVariables } from "./middleware.ts";
import { isAdmin, type MemberPreset, type TeamRole } from "../shared/team-roles.ts";

// Shared by the routes that touch team workspaces: who someone is in a team,
// what they can reach, and whether the client asking can read team keys.

export type { TeamRole } from "../shared/team-roles.ts";

/** What someone can do with one file: admin covers owner and admin. */
export type FileAccess = "admin" | "write" | "read" | "none";

/** The header new clients send to say they understand team keys. */
export const FEATURES_HEADER = "X-Klef-Features";
export const TEAM_KEYS_FEATURE = "team-keys";

/** The caller's role in a team workspace, or null if they are not in it. */
export async function teamRole(db: D1Database, userId: string, workspaceId: string): Promise<TeamRole | null> {
  const row = await db
    .prepare("SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?")
    .bind(workspaceId, userId)
    .first<{ role: TeamRole }>();
  return row?.role ?? null;
}

export function isAdminRole(role: TeamRole | null): boolean {
  return isAdmin(role);
}

/** A workspace as the caller can see it. A personal workspace's owner is its "owner". */
export interface WorkspaceAccess {
  workspaceId: string;
  ownerId: string;
  isTeam: boolean;
  keyGen: number | null;
  role: TeamRole;
  preset: MemberPreset;
}

/** The caller's place in a workspace, or null when it is not theirs to see. */
export async function workspaceAccess(db: D1Database, userId: string, workspaceId: string): Promise<WorkspaceAccess | null> {
  const row = await db
    .prepare(
      `SELECT w.id, w.user_id, w.key_gen, m.role, m.preset
       FROM workspaces w
       LEFT JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = ?1
       WHERE w.id = ?2 AND (w.user_id = ?1 OR m.user_id IS NOT NULL)`,
    )
    .bind(userId, workspaceId)
    .first<{ id: string; user_id: string; key_gen: number | null; role: TeamRole | null; preset: MemberPreset | null }>();
  if (!row) return null;
  // A team's members, owner included, have rows; a personal workspace has none.
  if (row.key_gen != null && !row.role) return null;
  return {
    workspaceId: row.id,
    ownerId: row.user_id,
    isTeam: row.key_gen != null,
    keyGen: row.key_gen,
    role: row.role ?? "owner",
    preset: row.preset ?? "admin",
  };
}

/** The caller's place in the workspace a project belongs to. */
export async function projectAccess(
  db: D1Database,
  userId: string,
  projectId: string,
): Promise<(WorkspaceAccess & { projectId: string }) | null> {
  const project = await db.prepare("SELECT workspace_id FROM projects WHERE id = ?").bind(projectId).first<{ workspace_id: string }>();
  if (!project) return null;
  const ws = await workspaceAccess(db, userId, project.workspace_id);
  return ws ? { ...ws, projectId } : null;
}

/** A member's granted access to one environment, from env_grants. */
export async function grantedAccess(
  db: D1Database,
  userId: string,
  projectId: string,
  environment: string,
): Promise<"read" | "write" | "none"> {
  const row = await db
    .prepare("SELECT access FROM env_grants WHERE user_id = ? AND project_id = ? AND environment = ?")
    .bind(userId, projectId, environment)
    .first<{ access: "read" | "write" }>();
  return row?.access ?? "none";
}

export interface FileRow {
  id: string;
  current_version_id: string | null;
  project_id: string;
  environment: string | null;
  workspace_id: string;
  /** The workspace's key generation: set for a team, null for personal. */
  team_key_gen: number | null;
  access: FileAccess;
}

/**
 * A file and what the caller can do with it, or null when it is not in a
 * workspace they belong to. Owners and admins: admin. Members: their grant on
 * the file's environment, or none.
 */
export async function fileAccess(db: D1Database, userId: string, fileId: string): Promise<FileRow | null> {
  const row = await db
    .prepare(
      `SELECT f.id, f.current_version_id, f.project_id, f.environment, p.workspace_id,
              w.key_gen AS team_key_gen, w.user_id AS owner_id, m.role, g.access AS granted
       FROM env_files f
       JOIN projects p ON f.project_id = p.id
       JOIN workspaces w ON p.workspace_id = w.id
       LEFT JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = ?1
       LEFT JOIN env_grants g ON g.user_id = ?1 AND g.project_id = f.project_id
                              AND g.environment = COALESCE(f.environment, '')
       WHERE f.id = ?2 AND (w.user_id = ?1 OR m.user_id IS NOT NULL)`,
    )
    .bind(userId, fileId)
    .first<{
      id: string;
      current_version_id: string | null;
      project_id: string;
      environment: string | null;
      workspace_id: string;
      team_key_gen: number | null;
      owner_id: string;
      role: TeamRole | null;
      granted: "read" | "write" | null;
    }>();
  if (!row) return null;
  if (row.team_key_gen != null && !row.role) return null;
  const access: FileAccess =
    row.team_key_gen == null || isAdmin(row.role) ? "admin" : (row.granted ?? "none");
  return {
    id: row.id,
    current_version_id: row.current_version_id,
    project_id: row.project_id,
    environment: row.environment,
    workspace_id: row.workspace_id,
    team_key_gen: row.team_key_gen,
    access,
  };
}

/** Changing who can open what is browser-only; a token gets 403. */
export function browserOnly(c: Context<{ Bindings: Env; Variables: AuthVariables }>) {
  return c.get("authKind") === "token"
    ? c.json({ ok: false, error: "Do this in the browser", code: "browser_only" }, 403)
    : null;
}

/** Record a team event: names and ids, never values. */
export function logEvent(
  db: D1Database,
  workspaceId: string,
  actorId: string,
  kind: string,
  detail: Record<string, unknown>,
): D1PreparedStatement {
  return db
    .prepare("INSERT INTO workspace_events (id, workspace_id, actor_id, kind, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), workspaceId, actorId, kind, JSON.stringify(detail), new Date().toISOString());
}

/**
 * A batch statement that fails the whole batch when `changed` (SQL, using
 * numbered parameters bound from `binds`) is true, and does nothing
 * otherwise. A route that reads state, awaits more queries, then writes in
 * one batch puts this in the batch to re-check that what it read still holds:
 * D1 runs a batch as one transaction, so a failing statement rolls back the
 * rest. SQLite has no RAISE outside triggers, so the failure is an insert of
 * NULL into a NOT NULL column; when `changed` is false it selects no row.
 * Catch the error with `isUnchangedGuard`.
 */
export function unchangedGuard(db: D1Database, changed: string, ...binds: unknown[]): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO workspace_events (id, workspace_id, actor_id, kind, detail, created_at)
       SELECT 'unchanged-guard', 'unchanged-guard', NULL, 'unchanged-guard', '{}', NULL WHERE ${changed}`,
    )
    .bind(...binds);
}

/** Whether a batch failed on its `unchangedGuard`. */
export function isUnchangedGuard(err: unknown): boolean {
  return String(err).includes("NOT NULL constraint failed: workspace_events.created_at");
}

/**
 * No teams on a self-hosted server: it is for one person (one account,
 * self-host-accounts.ts), so there is nobody to share with. Mirrors
 * isSelfHosted (self-hosted.ts), which reads the same variable.
 */
export function teamsEnabled(env: Env): boolean {
  return (env as { KLEF_SELF_HOSTED?: string }).KLEF_SELF_HOSTED !== "true";
}

export function teamsDisabled(c: Context<{ Bindings: Env; Variables: AuthVariables }>) {
  return teamsEnabled(c.env)
    ? null
    : c.json({ ok: false, error: "Teams are not available on a self-hosted server", code: "teams_disabled" }, 403);
}

/**
 * True when this request comes from a client that predates team keys: an
 * access token (the CLI) without the feature header. The browser app ships
 * with the server, so a session is always current. Such a client would try
 * the account DEK on a team blob and fail with a confusing error; it gets
 * 426 and an update message instead.
 */
export function isLegacyClient(c: Context<{ Bindings: Env; Variables: AuthVariables }>): boolean {
  if (c.get("authKind") !== "token") return false;
  const features = (c.req.header(FEATURES_HEADER) ?? "").split(",").map((f) => f.trim());
  return !features.includes(TEAM_KEYS_FEATURE);
}

export function upgradeRequired(c: Context<{ Bindings: Env; Variables: AuthVariables }>) {
  return c.json(
    {
      ok: false,
      error: "This project belongs to a team. Update klef to use it.",
      code: "upgrade_required",
    },
    426,
  );
}

/** The key label for a file's environment: "" when it has none. */
export function envKeyLabel(environment: string | null): string {
  return environment ?? "";
}

/**
 * Before an account is deleted (Better Auth's beforeDelete, auth.ts).
 * Returns why it cannot be, or null after doing what deletion needs:
 *
 * - An owner of a team that has other people in it would take the team
 *   with them (workspaces cascade from the owner), so that is refused until
 *   they remove the others or delete the team. A team of one goes with them.
 * - In teams the account is only a member of, the keys it held are flagged
 *   for rotation, as when someone leaves (design 8.5): the workspace key for
 *   an admin, the environment keys it was given for a member. The next admin
 *   to open the team rotates them.
 */
export async function prepareAccountDeletion(db: D1Database, userId: string): Promise<string | null> {
  const owned = await db
    .prepare(
      `SELECT w.name FROM workspaces w
       WHERE w.user_id = ?1 AND w.key_gen IS NOT NULL
         AND EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = w.id AND m.user_id <> ?1)`,
    )
    .bind(userId)
    .first<{ name: string }>();
  if (owned) {
    return `You own the team "${owned.name}", which has other people in it. Remove them or delete the team before deleting your account.`;
  }
  const memberships = await db
    .prepare("SELECT m.workspace_id, m.role FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = ? AND w.user_id <> ?")
    .bind(userId, userId)
    .all<{ workspace_id: string; role: TeamRole }>();
  const statements: D1PreparedStatement[] = [];
  for (const m of memberships.results) {
    if (isAdmin(m.role)) {
      statements.push(db.prepare("UPDATE workspaces SET rotation_due = 1 WHERE id = ?").bind(m.workspace_id));
    } else {
      statements.push(
        db
          .prepare(
            `UPDATE env_keys SET rotation_due = 1 WHERE EXISTS (
               SELECT 1 FROM env_grants g WHERE g.user_id = ? AND g.workspace_id = ?
                 AND g.project_id = env_keys.project_id AND g.environment = env_keys.environment AND g.wrapped_key IS NOT NULL)`,
          )
          .bind(userId, m.workspace_id),
      );
    }
    statements.push(logEvent(db, m.workspace_id, userId, "member.left", { userId, accountDeleted: true }));
  }
  if (statements.length) await db.batch(statements);
  return null;
}
