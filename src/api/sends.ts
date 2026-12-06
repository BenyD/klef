import { Hono } from "hono";
import type { AuthVariables } from "./middleware.ts";
import type { SendSummary } from "../shared/api-types.ts";
import { isSendExpiry, isSendId, MAX_SEND_BYTES, SEND_EXPIRY_OPTIONS } from "../shared/send.ts";
import type { KdfParams, WrappedKey } from "../shared/types.ts";

// One-time sends (src/shared/send.ts). The sender's browser encrypts under a
// key that lives only in the link's fragment, so everything stored here is
// opaque. `sends` is the sender's side, behind auth (index.ts); `openSend`
// is the recipient's, public, because a recipient needs no account.
export const sends = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
export const openSend = new Hono<{ Bindings: Env }>();

export const MAX_SEND_VIEWS = 5;
/** Sends a person can have waiting at once. */
export const MAX_ACTIVE_SENDS = 50;
/** How long a spent or expired send stays listed for its sender. */
const KEEP_LISTED_MS = 7 * 86_400_000;

// Base64 of the largest padded plaintext plus the GCM tag, with room for
// the encoding's padding.
const MAX_CIPHERTEXT_CHARS = Math.ceil(((MAX_SEND_BYTES + 4 + 16) * 4) / 3) + 4;

function isSendBlob(v: unknown): v is WrappedKey {
  if (typeof v !== "object" || v === null) return false;
  const b = v as Record<string, unknown>;
  return b.v === 1 && b.alg === "AES-GCM" && typeof b.nonce === "string" && typeof b.ciphertext === "string";
}

// The passphrase KDF runs in the recipient's tab, so a sender must not be
// able to pick a cost that hangs it: Argon2id up to 64 MiB and 10 passes,
// PBKDF2 up to 2 million iterations, 32-byte output.
function isKdfParams(v: unknown): v is KdfParams {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Record<string, unknown>;
  if (typeof p.salt !== "string" || p.salt.length > 64 || p.hashLengthBytes !== 32) return false;
  const int = (x: unknown, max: number) => Number.isInteger(x) && (x as number) >= 1 && (x as number) <= max;
  if (p.id === "argon2id") return int(p.iterations, 10) && int(p.memoryKiB, 65_536) && p.parallelism === 1;
  if (p.id === "pbkdf2-sha256") return p.hash === "SHA-256" && int(p.iterations, 2_000_000);
  return false;
}

/** Clear what has expired (blobs now, rows once their sender no longer needs to see them). */
function sweep(db: D1Database, now: Date) {
  return db.batch([
    db.prepare("UPDATE sends SET blob = NULL WHERE expires_at <= ? AND blob IS NOT NULL").bind(now.toISOString()),
    db.prepare("DELETE FROM sends WHERE expires_at <= ?").bind(new Date(now.getTime() - KEEP_LISTED_MS).toISOString()),
  ]);
}

sends.post("/", async (c) => {
  // Sends are browser-only: a link is a capability to a value, and an agent
  // that could mint one could read it.
  if (c.get("authKind") === "token") return c.json({ ok: false, error: "Create a send in the browser" }, 403);
  const body = (await c.req.json().catch(() => null)) as {
    id?: unknown;
    blob?: unknown;
    kdfParams?: unknown;
    expiresIn?: unknown;
    views?: unknown;
  } | null;
  if (!body || !isSendId(body.id) || !isSendBlob(body.blob)) {
    return c.json({ ok: false, error: "Invalid send" }, 400);
  }
  if (body.blob.ciphertext.length > MAX_CIPHERTEXT_CHARS) return c.json({ ok: false, error: "That is too large to send" }, 413);
  if (body.kdfParams !== undefined && !isKdfParams(body.kdfParams)) return c.json({ ok: false, error: "Invalid passphrase settings" }, 400);
  if (!isSendExpiry(body.expiresIn)) {
    const choices = SEND_EXPIRY_OPTIONS.map((o) => o.label);
    return c.json({ ok: false, error: `Pick an expiry of ${choices.slice(0, -1).join(", ")} or ${choices.at(-1)}` }, 400);
  }
  const views = body.views ?? 1;
  if (!Number.isInteger(views) || (views as number) < 1 || (views as number) > MAX_SEND_VIEWS) {
    return c.json({ ok: false, error: `Views must be between 1 and ${MAX_SEND_VIEWS}` }, 400);
  }

  const now = new Date();
  await sweep(c.env.DB, now);
  const userId = c.get("user").id;
  const active = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM sends WHERE user_id = ? AND blob IS NOT NULL")
    .bind(userId)
    .first<{ n: number }>();
  const cap = MAX_ACTIVE_SENDS;
  if ((active?.n ?? 0) >= cap) {
    return c.json(
      { ok: false, error: `You have ${cap} sends waiting. Revoke one or let it expire first.`, code: "too_many_sends" },
      409,
    );
  }

  const expiresAt = new Date(now.getTime() + (body.expiresIn as number) * 1000).toISOString();
  const inserted = await c.env.DB.prepare(
    `INSERT INTO sends (id, user_id, blob, kdf_params, views, views_left, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
  )
    .bind(
      body.id,
      userId,
      JSON.stringify(body.blob),
      body.kdfParams ? JSON.stringify(body.kdfParams) : null,
      views,
      views,
      expiresAt,
      now.toISOString(),
    )
    .run();
  // A 128-bit random id does not collide; a repeat is a replayed request.
  if (inserted.meta.changes === 0) return c.json({ ok: false, error: "Invalid send" }, 409);
  return c.json({ id: body.id, expiresAt }, 201);
});

/** Spent, expired and revoked sends per page of the Sent list. */
export const SENT_PAGE = 10;

type SendRow = {
  id: string;
  views: number;
  views_left: number;
  expires_at: string;
  opened_at: string | null;
  created_at: string;
  live: number;
  has_passphrase: number;
};

const cursorOf = (r: SendRow) => `${r.created_at}|${r.id}`;
function parseCursor(v: string | undefined): { createdAt: string; id: string } | null {
  if (!v) return null;
  const [createdAt, id] = v.split("|");
  return createdAt && id && !Number.isNaN(Date.parse(createdAt)) && isSendId(id) ? { createdAt, id } : null;
}

// The Sent list, newest first. The first page has every waiting send (a
// handful, capped by MAX_ACTIVE_SENDS) and the first SENT_PAGE of the
// rest; `next` asks for the rest after that, keyed on (created_at, id) so a
// page never repeats or skips a row as new sends arrive.
sends.get("/", async (c) => {
  if (c.get("authKind") === "token") return c.json({ ok: false, error: "List your sends in the browser", code: "browser_only" }, 403);
  await sweep(c.env.DB, new Date());
  const userId = c.get("user").id;
  const after = parseCursor(c.req.query("cursor"));
  if (c.req.query("cursor") !== undefined && !after) return c.json({ ok: false, error: "Invalid cursor" }, 400);
  const cols = `id, views, views_left, expires_at, opened_at, created_at, blob IS NOT NULL AS live, kdf_params IS NOT NULL AS has_passphrase`;

  const waiting = after
    ? []
    : (
        await c.env.DB.prepare(`SELECT ${cols} FROM sends WHERE user_id = ? AND blob IS NOT NULL ORDER BY created_at DESC, id DESC`)
          .bind(userId)
          .all<SendRow>()
      ).results;
  const rest = (
    await c.env.DB.prepare(
      `SELECT ${cols} FROM sends WHERE user_id = ? AND blob IS NULL
       ${after ? "AND (created_at < ? OR (created_at = ? AND id < ?))" : ""}
       ORDER BY created_at DESC, id DESC LIMIT ?`,
    )
      .bind(...(after ? [userId, after.createdAt, after.createdAt, after.id] : [userId]), SENT_PAGE + 1)
      .all<SendRow>()
  ).results;
  const more = rest.length > SENT_PAGE;
  const page = rest.slice(0, SENT_PAGE);

  const now = new Date().toISOString();
  const summary = (r: SendRow): SendSummary => ({
    id: r.id,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    views: r.views,
    viewsLeft: r.views_left,
    openedAt: r.opened_at,
    passphrase: !!r.has_passphrase,
    state: r.live ? "waiting" : r.views_left === 0 ? "opened" : r.expires_at <= now ? "expired" : "revoked",
  });
  return c.json({ sends: [...waiting, ...page].map(summary), next: more ? cursorOf(page[page.length - 1]!) : null });
});

sends.delete("/:id", async (c) => {
  if (c.get("authKind") === "token") return c.json({ ok: false, error: "Revoke a send in the browser" }, 403);
  const res = await c.env.DB.prepare("DELETE FROM sends WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), c.get("user").id)
    .run();
  if (res.meta.changes === 0) return c.json({ ok: false, error: "Not found" }, 404);
  return c.json({ ok: true });
});

// What the recipient's page shows before Reveal: when the link stops working,
// how many opens it has left and whether it needs a passphrase. Reading this
// spends nothing, and it says nothing about the value.
openSend.get("/:id", async (c) => {
  const id = c.req.param("id");
  const gone = () => c.json({ ok: false, error: "This link was already opened, or it expired or was revoked." }, 404);
  const limiter = c.env.SEND_OPEN_LIMITER;
  if (limiter) {
    const { success } = await limiter.limit({ key: c.req.header("CF-Connecting-IP") ?? "unknown" });
    if (!success) return c.json({ ok: false, error: "Too many attempts. Wait a minute and try again." }, 429);
  }
  if (!isSendId(id)) return gone();
  const now = new Date().toISOString();
  const row = await c.env.DB.prepare(
    `SELECT expires_at, views_left, kdf_params IS NOT NULL AS has_passphrase FROM sends
     WHERE id = ? AND views_left > 0 AND expires_at > ? AND blob IS NOT NULL`,
  )
    .bind(id, now)
    .first<{ expires_at: string; views_left: number; has_passphrase: number }>();
  if (!row) return gone();
  c.header("Cache-Control", "no-store");
  return c.json({ expiresAt: row.expires_at, viewsLeft: row.views_left, passphrase: !!row.has_passphrase });
});

// The recipient's one view. A POST, not a GET, so link previews (which only
// GET the page) cannot spend it. One conditional UPDATE takes the view, so a
// race for the last one has one winner; the blob is cleared right after.
openSend.post("/:id/open", async (c) => {
  const id = c.req.param("id");
  const gone = () => c.json({ ok: false, error: "This link was already opened, or it expired or was revoked." }, 404);
  const limiter = c.env.SEND_OPEN_LIMITER;
  if (limiter) {
    const { success } = await limiter.limit({ key: c.req.header("CF-Connecting-IP") ?? "unknown" });
    if (!success) return c.json({ ok: false, error: "Too many attempts. Wait a minute and try again." }, 429);
  }
  if (!isSendId(id)) return gone();
  const now = new Date().toISOString();
  const row = await c.env.DB.prepare(
    `UPDATE sends SET views_left = views_left - 1, opened_at = ?
     WHERE id = ? AND views_left > 0 AND expires_at > ? AND blob IS NOT NULL
     RETURNING blob, kdf_params, views_left`,
  )
    .bind(now, id, now)
    .first<{ blob: string; kdf_params: string | null; views_left: number }>();
  if (!row) return gone();
  if (row.views_left === 0) {
    await c.env.DB.prepare("UPDATE sends SET blob = NULL WHERE id = ?").bind(id).run();
  }
  c.header("Cache-Control", "no-store");
  return c.json({
    id,
    blob: JSON.parse(row.blob),
    ...(row.kdf_params ? { kdfParams: JSON.parse(row.kdf_params) } : {}),
    viewsLeft: row.views_left,
  });
});
