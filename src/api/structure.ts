import { Hono, type Context } from "hono";
import type { AuthVariables } from "./middleware.ts";
import {
  FRAMEWORKS,
  normalizeEnvironment,
  type Environment,
  type EnvFileNode,
  type Framework,
  type ProjectNode,
  type VaultTree,
  type WorkspaceNode,
} from "../shared/api-types.ts";
import { RESERVED_SLUGS, slugify } from "../shared/slug.ts";
import { environmentFromName } from "../shared/env-from-name.ts";
import type { TeamInfo } from "../shared/api-types.ts";
import { isPersonWrap } from "../shared/team-keys.ts";
import {
  envKeyLabel,
  fileAccess,
  grantedAccess,
  isAdminRole,
  isLegacyClient,
  projectAccess,
  teamsDisabled,
  teamsEnabled,
  upgradeRequired,
  workspaceAccess,
  type FileAccess,
  type FileRow,
  type TeamRole,
} from "./team-access.ts";
import { trackLater } from "./telemetry.ts";

// Workspaces / projects / env files (plaintext names). Auth is applied where
// these are mounted (index.ts), so the module stays unit-testable with a stub
// session. Every query is scoped to the owning user.
export const structure = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

const MAX_NAME = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function pushInto<T>(map: Map<string, T[]>, key: string, value: T): void {
  const arr = map.get(key);
  if (arr) arr.push(value);
  else map.set(key, [value]);
}

function cleanName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const name = input.trim();
  if (name.length === 0 || name.length > MAX_NAME) return null;
  return name;
}

/** null = no label; a valid label normalizes through; anything else is invalid. */
function cleanEnvironment(input: unknown): Environment | null | undefined {
  if (input === null) return null;
  if (typeof input !== "string") return undefined;
  return normalizeEnvironment(input) ?? undefined;
}

/** Same contract as cleanEnvironment, for the project framework field. */
function cleanFramework(input: unknown): Framework | null | undefined {
  if (input === null) return null;
  if (
    typeof input === "string" &&
    (FRAMEWORKS as readonly string[]).includes(input)
  ) {
    return input as Framework;
  }
  return undefined;
}

// Room for a 64px PNG as a data URL with margin; also caps pasted URLs.
const MAX_ICON_LENGTH = 150_000;

/** Same contract as cleanEnvironment, for the project icon field. */
function cleanIcon(input: unknown): string | null | undefined {
  if (input === null) return null;
  if (typeof input !== "string") return undefined;
  const icon = input.trim();
  if (!icon) return null;
  if (icon.length > MAX_ICON_LENGTH) return undefined;
  if (icon.startsWith("https://") || icon.startsWith("data:image/")) {
    return icon;
  }
  return undefined;
}

// Workspace names double as root URLs (klef.sh/<slug>), so beyond cleanName
// they must slugify to something routable, unreserved, and unique among the
// workspaces the user sees: their own and the teams they are in (two names
// that collapse to the same slug would share a URL). A team's name is checked
// only against its renamer's view, so the client still resolves a slug that
// is shared (see workspace-route.ts).
async function workspaceNameError(
  db: D1Database,
  userId: string,
  name: string,
  excludeId?: string,
): Promise<string | null> {
  const slug = slugify(name);
  if (!slug) return "Use at least one letter or number";
  if (RESERVED_SLUGS.has(slug)) return "That name is reserved";

  const rows = await db
    .prepare(
      `SELECT w.id, w.name FROM workspaces w
       LEFT JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = ?1
       WHERE w.user_id = ?1 OR m.user_id IS NOT NULL`,
    )
    .bind(userId)
    .all<{ id: string; name: string }>();
  const taken = rows.results.some(
    (w) => w.id !== excludeId && slugify(w.name) === slug,
  );
  return taken ? "A workspace with a similar name already exists" : null;
}

async function ownsWorkspace(db: D1Database, userId: string, id: string) {
  return !!(await db
    .prepare("SELECT 1 FROM workspaces WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .first());
}

/** Owners and admins manage a project's structure; members only use it. */
async function managesProject(db: D1Database, userId: string, id: string) {
  const access = await projectAccess(db, userId, id);
  return !!access && isAdminRole(access.role);
}

/** A file the caller can read: anyone in its workspace with access other than none. */
async function readableFile(db: D1Database, userId: string, id: string): Promise<FileRow | null> {
  const file = await fileAccess(db, userId, id);
  return file && file.access !== "none" ? file : null;
}

/** Is this workspace a team (has a workspace key)? */
async function isTeamWorkspace(db: D1Database, id: string): Promise<boolean> {
  const row = await db.prepare("SELECT key_gen FROM workspaces WHERE id = ?").bind(id).first<{ key_gen: number | null }>();
  return row?.key_gen != null;
}

/** Which key a version row names, for the response. */
function versionKey(row: { key_scope: string | null; key_gen: number | null }) {
  return { keyScope: row.key_scope, keyGen: row.key_gen };
}

function isBlob(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const b = v as Record<string, unknown>;
  return (
    typeof b.v === "number" &&
    b.alg === "AES-GCM" &&
    typeof b.nonce === "string" &&
    typeof b.ciphertext === "string"
  );
}

// --- read: the whole tree --------------------------------------------------

structure.get("/tree", async (c) => {
  const userId = c.get("user").id;

  // Every workspace the caller owns or is a member of. A team's owner is a
  // member too, so for teams the membership row is what decides.
  const visible = `(w.user_id = ?1 AND w.key_gen IS NULL) OR m.user_id IS NOT NULL`;
  const [ws, projects, files] = await Promise.all([
    c.env.DB.prepare(
      `SELECT w.id, w.name, w.icon, w.created_at, w.key_gen, m.role
       FROM workspaces w
       LEFT JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = ?1
       WHERE ${visible} ORDER BY w.created_at, w.name`,
    )
      .bind(userId)
      .all<{
        id: string;
        name: string;
        icon: string | null;
        created_at: string;
        key_gen: number | null;
        role: TeamRole | null;
      }>(),
    c.env.DB.prepare(
      `SELECT p.id, p.workspace_id, p.name, p.framework, p.icon, p.created_at
       FROM projects p JOIN workspaces w ON p.workspace_id = w.id
       LEFT JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = ?1
       WHERE ${visible} ORDER BY p.created_at, p.name`,
    )
      .bind(userId)
      .all<{
        id: string;
        workspace_id: string;
        name: string;
        framework: Framework | null;
        icon: string | null;
        created_at: string;
      }>(),
    c.env.DB.prepare(
      `SELECT f.id, f.project_id, f.name, f.current_version_id, f.environment, f.created_at,
              w.key_gen, m.role, g.access AS granted
       FROM env_files f
       JOIN projects p ON f.project_id = p.id
       JOIN workspaces w ON p.workspace_id = w.id
       LEFT JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = ?1
       LEFT JOIN env_grants g ON g.user_id = ?1 AND g.project_id = f.project_id
                              AND g.environment = COALESCE(f.environment, '')
       WHERE ${visible} ORDER BY f.created_at, f.name`,
    )
      .bind(userId)
      .all<{
        id: string;
        project_id: string;
        name: string;
        current_version_id: string | null;
        environment: Environment | null;
        created_at: string;
        key_gen: number | null;
        role: TeamRole | null;
        granted: "read" | "write" | null;
      }>(),
  ]);

  const fileNodes = new Map<string, EnvFileNode[]>();
  for (const f of files.results) {
    // Team files carry what the caller can do with them; files in an
    // environment they have no grant for are listed by name only.
    const access: FileAccess | undefined =
      f.key_gen == null ? undefined : isAdminRole(f.role) ? "admin" : (f.granted ?? "none");
    pushInto(fileNodes, f.project_id, {
      id: f.id,
      name: f.name,
      currentVersionId: access === "none" ? null : f.current_version_id,
      environment: f.environment,
      createdAt: f.created_at,
      ...(access ? { access } : {}),
    });
  }

  const projectNodes = new Map<string, ProjectNode[]>();
  for (const p of projects.results) {
    pushInto(projectNodes, p.workspace_id, {
      id: p.id,
      name: p.name,
      framework: p.framework,
      icon: p.icon,
      createdAt: p.created_at,
      files: fileNodes.get(p.id) ?? [],
    });
  }

  // A CLI from before teams would try its account key on a team's blobs, so
  // it is not shown teams at all; it sees exactly the tree it always did.
  const legacy = isLegacyClient(c);
  const shown = ws.results.filter((w) => !(legacy && w.key_gen != null));
  const teamIds = shown.filter((w) => w.key_gen != null).map((w) => w.id);
  const memberCounts = await (
    teamIds.length
      ? c.env.DB.prepare(
          `SELECT workspace_id, COUNT(*) AS n FROM workspace_members
           WHERE workspace_id IN (${teamIds.map(() => "?").join(", ")}) GROUP BY workspace_id`,
        )
          .bind(...teamIds)
          .all<{ workspace_id: string; n: number }>()
          .then((r) => new Map(r.results.map((x) => [x.workspace_id, x.n])))
      : Promise.resolve(new Map<string, number>())
  );
  const workspaces: WorkspaceNode[] = shown
    .map((w) => ({
      id: w.id,
      name: w.name,
      icon: w.icon,
      createdAt: w.created_at,
      team:
        w.key_gen != null
          ? ({
              keyGen: w.key_gen,
              role: w.role ?? "owner",
              members: memberCounts.get(w.id) ?? 1,
            } satisfies TeamInfo)
          : null,
      projects: projectNodes.get(w.id) ?? [],
    }));

  return c.json({ workspaces, teamsEnabled: teamsEnabled(c.env) } satisfies VaultTree);
});

// --- workspaces ------------------------------------------------------------

structure.post("/workspaces", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    name?: unknown;
    icon?: unknown;
    team?: { id?: unknown; wrappedKey?: unknown };
  };
  const name = cleanName(body.name);
  if (!name) return c.json({ ok: false, error: "Invalid name" }, 400);
  const icon = cleanIcon(body.icon ?? null);
  if (icon === undefined) {
    return c.json({ ok: false, error: "Invalid icon" }, 400);
  }
  const slugError = await workspaceNameError(c.env.DB, c.get("user").id, name);
  if (slugError) return c.json({ ok: false, error: slugError }, 400);

  const id = crypto.randomUUID();
  if (body.team !== undefined) {
    return createTeam(c, { id: body.team?.id, name, icon, wrappedKey: body.team?.wrappedKey });
  }
  await c.env.DB.prepare(
    "INSERT INTO workspaces (id, user_id, name, icon) VALUES (?, ?, ?, ?)",
  )
    .bind(id, c.get("user").id, name, icon)
    .run();
  return c.json({ id, name }, 201);
});

// A new team: the workspace, its first workspace key (wrapped by the owner to
// themself) and the owner's membership.
// Browser-only, like every change to who can open what.
async function createTeam(
  c: Context<{ Bindings: Env; Variables: AuthVariables }>,
  team: { id: unknown; name: string; icon: string | null; wrappedKey: unknown },
) {
  if (c.get("authKind") === "token") {
    return c.json({ ok: false, error: "Create a team in the browser" }, 403);
  }
  const disabled = teamsDisabled(c);
  if (disabled) return disabled;
  // The client picks a team's id, because the workspace key's wrap is bound
  // to it and is made before the workspace exists.
  if (typeof team.id !== "string" || !UUID.test(team.id)) {
    return c.json({ ok: false, error: "Invalid workspace id" }, 400);
  }
  const teamId = team.id;
  if (await c.env.DB.prepare("SELECT 1 FROM workspaces WHERE id = ?").bind(teamId).first()) {
    return c.json({ ok: false, error: "Invalid workspace id" }, 409);
  }
  const wrap = team.wrappedKey;
  if (!isPersonWrap(wrap) || wrap.gen !== 1) {
    return c.json({ ok: false, error: "Invalid workspace key" }, 400);
  }
  const userId = c.get("user").id;
  const key = await c.env.DB.prepare("SELECT fingerprint FROM user_keys WHERE user_id = ?")
    .bind(userId)
    .first<{ fingerprint: string }>();
  if (!key) return c.json({ ok: false, error: "Set up your sharing key first" }, 409);
  if (wrap.sender !== key.fingerprint) {
    return c.json({ ok: false, error: "The workspace key must be wrapped by you" }, 400);
  }

  const now = new Date();
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO workspaces (id, user_id, name, icon, key_gen) VALUES (?, ?, ?, ?, 1)",
    ).bind(teamId, userId, team.name, team.icon),
    c.env.DB.prepare(
      `INSERT INTO workspace_members (workspace_id, user_id, role, wrapped_key, key_gen, created_at)
       VALUES (?, ?, 'owner', ?, 1, ?)`,
    ).bind(teamId, userId, JSON.stringify(wrap), now.toISOString()),
  ]);
  return c.json({ id: teamId, name: team.name, team: { keyGen: 1, role: "owner", members: 1 } satisfies TeamInfo }, 201);
}

structure.patch("/workspaces/:id", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    name?: unknown;
    icon?: unknown;
  };
  const sets: string[] = [];
  const binds: (string | null)[] = [];

  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (!name) return c.json({ ok: false, error: "Invalid name" }, 400);
    const slugError = await workspaceNameError(
      c.env.DB,
      c.get("user").id,
      name,
      c.req.param("id"),
    );
    if (slugError) return c.json({ ok: false, error: slugError }, 400);
    sets.push("name = ?");
    binds.push(name);
  }

  if (body.icon !== undefined) {
    const icon = cleanIcon(body.icon);
    if (icon === undefined) {
      return c.json({ ok: false, error: "Invalid icon" }, 400);
    }
    sets.push("icon = ?");
    binds.push(icon);
  }

  if (sets.length === 0) {
    return c.json({ ok: false, error: "Nothing to update" }, 400);
  }

  const res = await c.env.DB.prepare(
    `UPDATE workspaces SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`,
  )
    .bind(...binds, c.req.param("id"), c.get("user").id)
    .run();
  if (res.meta.changes === 0) return c.json({ ok: false, error: "Not found" }, 404);
  return c.json({ ok: true });
});

structure.delete("/workspaces/:id", async (c) => {
  const userId = c.get("user").id;
  const id = c.req.param("id");
  if (!(await ownsWorkspace(c.env.DB, userId, id))) {
    return c.json({ ok: false, error: "Not found" }, 404);
  }

  // Every account keeps at least one workspace; the last one can only be
  // renamed, never deleted (mirrored in the UI's account settings).
  // Teams do not count: everyone keeps a personal workspace of their own.
  const row = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM workspaces WHERE user_id = ? AND key_gen IS NULL",
  )
    .bind(userId)
    .first<{ n: number }>();
  if (!(await isTeamWorkspace(c.env.DB, id)) && (row?.n ?? 0) <= 1) {
    return c.json(
      { ok: false, error: "You can't delete your only workspace" },
      409,
    );
  }

  // A team is deleted only once its owner is alone in it: deleting it would
  // take everyone else's secrets with it. Removing people first tells each
  // of them (they are emailed).
  if (await isTeamWorkspace(c.env.DB, id)) {
    const others = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM workspace_members WHERE workspace_id = ? AND user_id <> ?")
      .bind(id, userId)
      .first<{ n: number }>();
    if ((others?.n ?? 0) > 0) {
      const n = others!.n;
      return c.json(
        { ok: false, error: `Remove the ${n === 1 ? "other person" : `${n} other people`} from this team before deleting it.` },
        409,
      );
    }
  }

  await c.env.DB.prepare("DELETE FROM workspaces WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .run();
  return c.json({ ok: true });
});

// --- projects --------------------------------------------------------------

structure.post("/projects", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    workspaceId?: unknown;
    name?: unknown;
    framework?: unknown;
    icon?: unknown;
  };
  const name = cleanName(body.name);
  if (!name || typeof body.workspaceId !== "string") {
    return c.json({ ok: false, error: "Invalid payload" }, 400);
  }
  const framework = cleanFramework(body.framework ?? null);
  if (framework === undefined) {
    return c.json({ ok: false, error: "Invalid framework" }, 400);
  }
  const icon = cleanIcon(body.icon ?? null);
  if (icon === undefined) {
    return c.json({ ok: false, error: "Invalid icon" }, 400);
  }
  const ws = await workspaceAccess(c.env.DB, c.get("user").id, body.workspaceId);
  if (!ws) return c.json({ ok: false, error: "Not found" }, 404);
  if (!isAdminRole(ws.role)) return c.json({ ok: false, error: "Ask a team admin to add a project", code: "not_admin" }, 403);

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    "INSERT INTO projects (id, workspace_id, name, framework, icon) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(id, body.workspaceId, name, framework, icon)
    .run();
  return c.json({ id, name }, 201);
});

structure.patch("/projects/:id", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    name?: unknown;
    framework?: unknown;
    icon?: unknown;
    workspaceId?: unknown;
  };

  // Accept name, framework, icon, and/or workspaceId (a move); at least one
  // must be present and valid.
  const sets: string[] = [];
  const binds: (string | null)[] = [];
  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (!name) return c.json({ ok: false, error: "Invalid name" }, 400);
    sets.push("name = ?");
    binds.push(name);
  }
  if ("framework" in body) {
    const framework = cleanFramework(body.framework);
    if (framework === undefined) {
      return c.json({ ok: false, error: "Invalid framework" }, 400);
    }
    sets.push("framework = ?");
    binds.push(framework);
  }
  if ("icon" in body) {
    const icon = cleanIcon(body.icon);
    if (icon === undefined) {
      return c.json({ ok: false, error: "Invalid icon" }, 400);
    }
    sets.push("icon = ?");
    binds.push(icon);
  }
  if ("workspaceId" in body) {
    // Reparenting the project moves its files too (they reference the project,
    // not the workspace). The destination must belong to the same user, so
    // one DEK still covers everything — no re-encryption.
    if (
      typeof body.workspaceId !== "string" ||
      !(await ownsWorkspace(c.env.DB, c.get("user").id, body.workspaceId))
    ) {
      return c.json({ ok: false, error: "Invalid workspace" }, 400);
    }
    // Into or out of a team means new keys for every version (design 6.3),
    // which the browser does through POST /projects/:id/move (moves.ts);
    // only personal-to-personal moves are a plain reparent here.
    const source = await c.env.DB.prepare("SELECT workspace_id FROM projects WHERE id = ?")
      .bind(c.req.param("id"))
      .first<{ workspace_id: string }>();
    if (
      (await isTeamWorkspace(c.env.DB, body.workspaceId)) ||
      (source && (await isTeamWorkspace(c.env.DB, source.workspace_id)))
    ) {
      return c.json({ ok: false, error: "Moving a project into or out of a team re-encrypts it; use Move in the app" }, 409);
    }
    sets.push("workspace_id = ?");
    binds.push(body.workspaceId);
  }
  if (sets.length === 0) return c.json({ ok: false, error: "Empty update" }, 400);

  if (!(await managesProject(c.env.DB, c.get("user").id, c.req.param("id")))) {
    return c.json({ ok: false, error: "Not found" }, 404);
  }
  await c.env.DB.prepare(`UPDATE projects SET ${sets.join(", ")} WHERE id = ?`)
    .bind(...binds, c.req.param("id"))
    .run();
  return c.json({ ok: true });
});

structure.delete("/projects/:id", async (c) => {
  if (!(await managesProject(c.env.DB, c.get("user").id, c.req.param("id")))) {
    return c.json({ ok: false, error: "Not found" }, 404);
  }
  await c.env.DB.prepare("DELETE FROM projects WHERE id = ?")
    .bind(c.req.param("id"))
    .run();
  return c.json({ ok: true });
});

// --- env files -------------------------------------------------------------

structure.post("/files", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    projectId?: unknown;
    name?: unknown;
    environment?: unknown;
  };
  const name = cleanName(body.name);
  if (!name || typeof body.projectId !== "string") {
    return c.json({ ok: false, error: "Invalid payload" }, 400);
  }
  const explicit = cleanEnvironment(body.environment ?? null);
  if (explicit === undefined) {
    return c.json({ ok: false, error: "Invalid environment" }, 400);
  }
  // Owners and admins add files anywhere; a member, where they can write.
  const project = await projectAccess(c.env.DB, c.get("user").id, body.projectId);
  if (!project) return c.json({ ok: false, error: "Not found" }, 404);
  // In a team the label decides which key (and so who) can open a file, so
  // a file created without one takes the label its name implies: a
  // `.env.production` must not land under the unlabelled key that a
  // Developer is given.
  const environment = project.isTeam ? (explicit ?? environmentFromName(name)) : explicit;
  if (
    !isAdminRole(project.role) &&
    (await grantedAccess(c.env.DB, c.get("user").id, body.projectId, envKeyLabel(environment))) !== "write"
  ) {
    return c.json({ ok: false, error: "You cannot add files in this environment", code: "no_access" }, 403);
  }

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    "INSERT INTO env_files (id, project_id, name, environment) VALUES (?, ?, ?, ?)",
  )
    .bind(id, body.projectId, name, environment)
    .run();
  return c.json({ id, name }, 201);
});

structure.patch("/files/:id", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    name?: unknown;
    environment?: unknown;
  };

  // Accept name and/or environment; at least one must be present and valid.
  const sets: string[] = [];
  const binds: (string | null)[] = [];
  let newName: string | null = null;
  let envIndex = -1;
  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (!name) return c.json({ ok: false, error: "Invalid name" }, 400);
    sets.push("name = ?");
    binds.push(name);
    newName = name;
  }
  if ("environment" in body) {
    const environment = cleanEnvironment(body.environment);
    if (environment === undefined) {
      return c.json({ ok: false, error: "Invalid environment" }, 400);
    }
    sets.push("environment = ?");
    envIndex = binds.push(environment) - 1;
  }
  if (sets.length === 0) return c.json({ ok: false, error: "Empty update" }, 400);

  // Renaming or relabelling is structure: owners and admins.
  const owned = await fileAccess(c.env.DB, c.get("user").id, c.req.param("id"));
  if (!owned || owned.access !== "admin") return c.json({ ok: false, error: "Not found" }, 404);

  // Clearing a team file's label falls back to what its name implies, as on
  // creation, so the label (which picks the key) never silently becomes "".
  if (owned.team_key_gen != null && envIndex >= 0 && binds[envIndex] === null) {
    const current = await c.env.DB.prepare("SELECT name FROM env_files WHERE id = ?").bind(owned.id).first<{ name: string }>();
    binds[envIndex] = environmentFromName(newName ?? current?.name ?? "");
  }

  // In a team each environment has its own key, so relabelling a file with
  // history would leave its versions under the other environment's key.
  // That move re-encrypts the history (design 4.8) and is not built yet.
  if (
    "environment" in body &&
    owned.team_key_gen != null &&
    owned.current_version_id != null &&
    envKeyLabel(envIndex >= 0 ? binds[envIndex]! : null) !== envKeyLabel(owned.environment)
  ) {
    return c.json(
      { ok: false, error: "Changing the environment of a team file with history is not available yet" },
      409,
    );
  }

  await c.env.DB.prepare(`UPDATE env_files SET ${sets.join(", ")} WHERE id = ?`)
    .bind(...binds, c.req.param("id"))
    .run();
  return c.json({ ok: true });
});

structure.delete("/files/:id", async (c) => {
  const owned = await fileAccess(c.env.DB, c.get("user").id, c.req.param("id"));
  if (!owned || owned.access !== "admin") return c.json({ ok: false, error: "Not found" }, 404);

  await c.env.DB.prepare("DELETE FROM env_files WHERE id = ?")
    .bind(c.req.param("id"))
    .run();
  return c.json({ ok: true });
});

// --- env versions (Phase 5: the save flow) ---------------------------------

// The current (latest) version's opaque blob, for in-browser decrypt + diff.
structure.get("/files/:id/current", async (c) => {
  const file = await readableFile(c.env.DB, c.get("user").id, c.req.param("id"));
  if (!file) return c.json({ ok: false, error: "Not found" }, 404);
  if (file.team_key_gen != null && isLegacyClient(c)) return upgradeRequired(c);
  if (!file.current_version_id) return c.json({ version: null });

  const row = await c.env.DB.prepare(
    "SELECT id, blob, created_at, key_scope, key_gen FROM env_versions WHERE id = ?",
  )
    .bind(file.current_version_id)
    .first<VersionRow>();
  if (!row) return c.json({ version: null });

  return c.json({
    version: { id: row.id, blob: JSON.parse(row.blob), createdAt: row.created_at, ...versionKey(row) },
  });
});

interface VersionRow {
  id: string;
  blob: string;
  created_at: string;
  key_scope: string | null;
  key_gen: number | null;
}

// Version history (newest first), with a flag for the current one.
structure.get("/files/:id/versions", async (c) => {
  const file = await readableFile(c.env.DB, c.get("user").id, c.req.param("id"));
  if (!file) return c.json({ ok: false, error: "Not found" }, 404);
  if (file.team_key_gen != null && isLegacyClient(c)) return upgradeRequired(c);

  const rows = await c.env.DB.prepare(
    // rowid tiebreak keeps ordering deterministic when two saves land in the
    // same millisecond (created_at would otherwise tie).
    "SELECT id, created_at FROM env_versions WHERE env_file_id = ? ORDER BY created_at DESC, rowid DESC",
  )
    .bind(file.id)
    .all<{ id: string; created_at: string }>();

  return c.json({
    versions: rows.results.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      isCurrent: r.id === file.current_version_id,
    })),
  });
});

// A specific version's opaque blob (for viewing / restoring in-browser).
structure.get("/files/:id/versions/:vid", async (c) => {
  const file = await readableFile(c.env.DB, c.get("user").id, c.req.param("id"));
  if (!file) return c.json({ ok: false, error: "Not found" }, 404);

  if (file.team_key_gen != null && isLegacyClient(c)) return upgradeRequired(c);

  const row = await c.env.DB.prepare(
    "SELECT id, blob, created_at, key_scope, key_gen FROM env_versions WHERE id = ? AND env_file_id = ?",
  )
    .bind(c.req.param("vid"), file.id)
    .first<VersionRow>();
  if (!row) return c.json({ ok: false, error: "Not found" }, 404);

  return c.json({
    version: { id: row.id, blob: JSON.parse(row.blob), createdAt: row.created_at, ...versionKey(row) },
  });
});

// Save a new version: insert the blob and atomically advance current_version_id.
structure.post("/files/:id/versions", async (c) => {
  const file = await readableFile(c.env.DB, c.get("user").id, c.req.param("id"));
  if (!file) return c.json({ ok: false, error: "Not found" }, 404);
  if (file.access === "read") {
    return c.json({ ok: false, error: "You can read this environment but not change it", code: "read_only" }, 403);
  }

  const body = (await c.req.json().catch(() => ({}))) as { blob?: unknown; keyGen?: unknown; baseVersionId?: unknown };
  if (!isBlob(body.blob)) return c.json({ ok: false, error: "Invalid blob" }, 400);
  // The version this edit started from, when the client says (null: the file
  // had none). If someone saved since, the save is refused, so two people
  // editing at once are warned instead of the later one silently winning.
  // Left out, the save goes through as before (older clients, "save anyway").
  const checkBase = body.baseVersionId !== undefined;
  if (checkBase && body.baseVersionId !== null && typeof body.baseVersionId !== "string") {
    return c.json({ ok: false, error: "Invalid base version" }, 400);
  }
  const base = checkBase ? (body.baseVersionId as string | null) : null;

  // A team version is encrypted under its environment's key and must name the
  // current generation, so nothing keeps writing under a key that was rotated
  // away from someone. A personal version names none.
  let keyScope: string | null = null;
  let keyGen: number | null = null;
  if (file.team_key_gen != null) {
    if (isLegacyClient(c)) return upgradeRequired(c);
    if (!Number.isInteger(body.keyGen)) return c.json({ ok: false, error: "Missing key generation" }, 400);
    const envKey = await c.env.DB.prepare("SELECT id, gen FROM env_keys WHERE project_id = ? AND environment = ?")
      .bind(file.project_id, envKeyLabel(file.environment))
      .first<{ id: string; gen: number }>();
    if (!envKey) {
      return c.json({ ok: false, error: "This environment has no key yet", code: "no_env_key" }, 409);
    }
    if (envKey.gen !== body.keyGen) {
      return c.json({ ok: false, error: "The key changed; fetch it again", code: "key_rotated", keyGen: envKey.gen }, 409);
    }
    keyScope = envKey.id;
    keyGen = envKey.gen;
  } else if (body.keyGen !== undefined) {
    return c.json({ ok: false, error: "Personal files do not take a key generation" }, 400);
  }

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  // The generation check is part of the write: if a rotation lands between
  // the read above and this batch, the insert matches nothing and the
  // version is refused, rather than stored under a revoked generation. The
  // base check is too, so of two saves from the same base one wins.
  const [inserted] = await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO env_versions (id, env_file_id, blob, created_at, key_scope, key_gen)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6
       WHERE (?5 IS NULL OR EXISTS (SELECT 1 FROM env_keys WHERE id = ?5 AND gen = ?6))
         AND (?7 = 0 OR (SELECT current_version_id FROM env_files WHERE id = ?2) IS ?8)`,
    ).bind(id, file.id, JSON.stringify(body.blob), createdAt, keyScope, keyGen, checkBase ? 1 : 0, base),
    c.env.DB.prepare(
      "UPDATE env_files SET current_version_id = ?1 WHERE id = ?2 AND EXISTS (SELECT 1 FROM env_versions WHERE id = ?1)",
    ).bind(id, file.id),
  ]);
  if (inserted!.meta.changes === 0) {
    if (checkBase) {
      const now = await c.env.DB.prepare("SELECT current_version_id AS id FROM env_files WHERE id = ?")
        .bind(file.id)
        .first<{ id: string | null }>();
      if ((now?.id ?? null) !== base) {
        return c.json(
          {
            ok: false,
            error: "Someone saved a newer version while you were editing",
            code: "version_conflict",
            currentVersionId: now?.id ?? null,
          },
          409,
        );
      }
    }
    return c.json({ ok: false, error: "The key changed; fetch it again", code: "key_rotated" }, 409);
  }

  // A token is the CLI (or the MCP server); a browser session is the web app.
  const versions = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM env_versions WHERE env_file_id = ?")
    .bind(file.id)
    .first<{ n: number }>();
  trackLater(c, {
    event: "file_saved",
    client: c.get("tokenId") ? "cli" : "web",
    first_version: (versions?.n ?? 0) <= 1,
    team: file.team_key_gen != null,
  });

  return c.json({ id, createdAt }, 201);
});
