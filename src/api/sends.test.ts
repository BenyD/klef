import { env, SELF } from "cloudflare:test";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import app from "./index.ts";
import { MAX_ACTIVE_SENDS, openSend, SENT_PAGE, sends } from "./sends.ts";
import type { AuthKind, AuthVariables } from "./middleware.ts";
import { createSend, openSend as decryptSend, SEND_EXPIRY_OPTIONS, type StoredSend } from "../shared/send.ts";
import type { SendSummary } from "../shared/api-types.ts";
import { newKdfParams } from "../shared/crypto.ts";

// One-time sends against real D1: the sender's side behind a stub session,
// the recipient's side exactly as the public app mounts it.

function senderApp(userId: string, authKind: AuthKind = "session") {
  const a = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
  a.use("*", async (c, next) => {
    c.set("user", { id: userId, email: `${userId}@test.dev`, name: userId });
    c.set("sessionId", authKind === "session" ? "stub" : null);
    c.set("authKind", authKind);
    c.set("tokenId", null);
    await next();
  });
  a.route("/sends", sends);
  return a;
}
const recipient = new Hono<{ Bindings: Env }>().route("/s", openSend);

async function seedUser(id: string) {
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)")
    .bind(id, id, `${id}@test.dev`, now, now)
    .run();
}

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

async function make(sender: ReturnType<typeof senderApp>, text: string, opts: { views?: number; expiresIn?: number } = {}) {
  const { stored, fragmentKey } = await createSend(text);
  const res = await sender.request(
    "/sends",
    json("POST", { id: stored.id, blob: stored.blob, kdfParams: stored.kdfParams, expiresIn: opts.expiresIn ?? 86_400, views: opts.views ?? 1 }),
    env,
  );
  return { res, stored, fragmentKey };
}

const open = (id: string) => recipient.request(`/s/${id}/open`, { method: "POST" }, env);

describe("sends", () => {
  it("open once for the recipient, who decrypts with the link's key, then never again", async () => {
    await seedUser("s1");
    const sender = senderApp("s1");
    const { res, stored, fragmentKey } = await make(sender, "sk_live_123");
    expect(res.status).toBe(201);

    const first = await open(stored.id);
    expect(first.status).toBe(200);
    expect(first.headers.get("Cache-Control")).toBe("no-store");
    const served = (await first.json()) as StoredSend;
    expect(await decryptSend(served, fragmentKey)).toBe("sk_live_123");

    expect((await open(stored.id)).status).toBe(404);
    const row = await env.DB.prepare("SELECT blob FROM sends WHERE id = ?").bind(stored.id).first<{ blob: string | null }>();
    expect(row?.blob).toBeNull();

    const list = (await (await sender.request("/sends", {}, env)).json()) as { sends: SendSummary[] };
    expect(list.sends[0]).toMatchObject({ id: stored.id, state: "opened", viewsLeft: 0 });
    expect(list.sends[0]!.openedAt).not.toBeNull();
    expect(JSON.stringify(list)).not.toContain(stored.blob.ciphertext);
  });

  it("give the last view to exactly one of two racing opens", async () => {
    await seedUser("s2");
    const { stored } = await make(senderApp("s2"), "race");
    const results = await Promise.all([open(stored.id), open(stored.id), open(stored.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 404, 404]);
  });

  it("allow several views when asked, and keep the passphrase settings", async () => {
    await seedUser("s3");
    // The server never runs the KDF (and workerd refuses Argon2's wasm), so
    // the passphrase settings here are stored and served as given.
    const { stored, fragmentKey } = await createSend("shared");
    const kdfParams = newKdfParams();
    const created = await senderApp("s3").request(
      "/sends",
      json("POST", { id: stored.id, blob: stored.blob, kdfParams, expiresIn: 3600, views: 2 }),
      env,
    );
    expect(created.status).toBe(201);
    const a = (await (await open(stored.id)).json()) as StoredSend & { viewsLeft: number };
    expect(a.viewsLeft).toBe(1);
    expect(a.kdfParams).toEqual(kdfParams);
    expect(await decryptSend({ id: a.id, blob: a.blob }, fragmentKey)).toBe("shared");
    expect((await open(stored.id)).status).toBe(200);
    expect((await open(stored.id)).status).toBe(404);
  });

  it("tell the recipient's page what a link allows, without spending a view", async () => {
    await seedUser("s20");
    const sender = senderApp("s20");
    const { stored } = await createSend("peek");
    const made = await sender.request(
      "/sends",
      json("POST", { id: stored.id, blob: stored.blob, kdfParams: newKdfParams(), expiresIn: 3 * 86_400, views: 1 }),
      env,
    );
    expect(made.status).toBe(201);
    const { expiresAt } = (await made.json()) as { expiresAt: string };

    const status = () => recipient.request(`/s/${stored.id}`, {}, env);
    for (let i = 0; i < 3; i++) {
      const res = await status();
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      const body = (await res.json()) as Record<string, unknown>;
      expect(body).toEqual({ expiresAt, viewsLeft: 1, passphrase: true });
    }
    // Checking spent nothing: the one view is still there, and then gone.
    expect((await open(stored.id)).status).toBe(200);
    expect((await status()).status).toBe(404);
    expect((await recipient.request("/s/not-an-id", {}, env)).status).toBe(404);
  });

  it("take every offered expiry, and only those", async () => {
    await seedUser("s21");
    const sender = senderApp("s21");
    for (const { seconds } of SEND_EXPIRY_OPTIONS) {
      const before = Date.now();
      const { res, stored } = await make(sender, "t", { expiresIn: seconds });
      expect(res.status).toBe(201);
      const { expiresAt } = (await res.json()) as { expiresAt: string };
      expect(Math.abs(new Date(expiresAt).getTime() - before - seconds * 1000)).toBeLessThan(5000);
      await sender.request(`/sends/${stored.id}`, { method: "DELETE" }, env);
    }
    const odd = await make(sender, "t", { expiresIn: 2 * 86_400 });
    expect(odd.res.status).toBe(400);
    expect(((await odd.res.json()) as { error: string }).error).toBe("Pick an expiry of 15 minutes, 1 hour, 1 day, 3 days, 7 days or 30 days");
  });

  it("stop opening once expired or revoked", async () => {
    await seedUser("s4");
    const sender = senderApp("s4");
    const { stored } = await make(sender, "soon");
    await env.DB.prepare("UPDATE sends SET expires_at = ? WHERE id = ?").bind(new Date(Date.now() - 1000).toISOString(), stored.id).run();
    expect((await open(stored.id)).status).toBe(404);

    const revoked = await make(sender, "revoke me");
    expect((await sender.request(`/sends/${revoked.stored.id}`, { method: "DELETE" }, env)).status).toBe(200);
    expect((await open(revoked.stored.id)).status).toBe(404);
    // Another account cannot revoke yours.
    await seedUser("s5");
    const other = await make(sender, "mine");
    expect((await senderApp("s5").request(`/sends/${other.stored.id}`, { method: "DELETE" }, env)).status).toBe(404);
  });

  it("refuse bad input, oversized blobs, too many waiting sends, and tokens", async () => {
    await seedUser("s6");
    const sender = senderApp("s6");
    const { stored } = await createSend("x");
    const post = (body: Record<string, unknown>) =>
      sender.request("/sends", json("POST", { id: stored.id, blob: stored.blob, expiresIn: 3600, views: 1, ...body }), env);
    expect((await post({ id: "../../x" })).status).toBe(400);
    expect((await post({ blob: { v: 1 } })).status).toBe(400);
    expect((await post({ expiresIn: 60 })).status).toBe(400);
    expect((await post({ views: 6 })).status).toBe(400);
    expect((await post({ blob: { ...stored.blob, ciphertext: "A".repeat(100_000) } })).status).toBe(413);
    expect((await post({ kdfParams: { id: "nope" } })).status).toBe(400);

    // Agents with a CLI token can neither mint nor revoke a link to a value.
    const asToken = senderApp("s6", "token");
    expect((await asToken.request("/sends", json("POST", { id: stored.id, blob: stored.blob, expiresIn: 3600 }), env)).status).toBe(403);

    for (let i = 0; i < MAX_ACTIVE_SENDS; i++) expect((await make(sender, `n${i}`)).res.status).toBe(201);
    const over = await make(sender, "one more");
    expect(over.res.status).toBe(409);
  });

  it("need an account to create, and none to open", async () => {
    expect((await SELF.fetch("https://klef.test/api/sends")).status).toBe(401);
    const res = await SELF.fetch("https://klef.test/api/s/AAAAAAAAAAAAAAAAAAAAAA/open", { method: "POST" });
    expect(res.status).toBe(404);
  });

  it("serve the recipient's page with no referrer, no caching, no indexing and a strict CSP", async () => {
    const shell = "<html><head><script>(function(){})();</script></head><body><script type=\"module\" src=\"/a.js\"></script></body></html>";
    const assets = { fetch: async () => new Response(shell, { headers: { "content-type": "text/html" } }) } as unknown as Fetcher;
    const res = await app.request("https://klef.sh/s/AAAAAAAAAAAAAAAAAAAAAA", {}, { ...env, ASSETS: assets });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(shell);
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Robots-Tag")).toContain("noindex");
    const csp = res.headers.get("Content-Security-Policy")!;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    // The build inlines small fonts as data: URLs; without this they are blocked.
    expect(csp).toContain("font-src 'self' data:");
    expect(csp).not.toContain(" 'unsafe-eval'");
    expect(csp).toMatch(/script-src 'self' 'wasm-unsafe-eval' 'sha256-/);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("(function(){})();"));
    expect(csp).toContain(`'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`);
    expect(csp).not.toContain("'unsafe-inline'; style");

    // Only local development (Vite adds an unhashable preamble) allows inline scripts.
    const local = await app.request("http://localhost:5173/s/AAAAAAAAAAAAAAAAAAAAAA", {}, { ...env, ASSETS: assets });
    expect(local.headers.get("Content-Security-Policy")).toContain("script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'");
  });

  it("caps the passphrase cost a sender can impose, keeps the list browser-only, and rate-limits opens", async () => {
    await seedUser("s9");
    const sender = senderApp("s9");
    const { stored } = await createSend("x");
    const heavy = { ...newKdfParams(), memoryKiB: 4_000_000 };
    expect((await sender.request("/sends", json("POST", { id: stored.id, blob: stored.blob, kdfParams: heavy, expiresIn: 3600 }), env)).status).toBe(400);
    expect((await senderApp("s9", "token").request("/sends", {}, env)).status).toBe(403);

    let calls = 0;
    const limited = { ...env, SEND_OPEN_LIMITER: { limit: async () => ({ success: ++calls <= 1 }) } } as Env;
    expect((await recipient.request(`/s/${stored.id}/open`, { method: "POST" }, limited)).status).toBe(404);
    expect((await recipient.request(`/s/${stored.id}/open`, { method: "POST" }, limited)).status).toBe(429);
  });

  it("page the Sent list: every waiting send first, then the rest a page at a time", async () => {
    await seedUser("s30");
    const sender = senderApp("s30");
    const live = await make(sender, "still waiting");
    expect(live.res.status).toBe(201);
    // Thirteen spent sends, all made in the same instant, so the cursor's
    // tie-break on id is what keeps pages from repeating or skipping.
    const at = new Date(Date.now() - 60_000).toISOString();
    const spent: string[] = [];
    for (let i = 0; i < SENT_PAGE + 3; i++) {
      const { stored } = await make(sender, `spent ${i}`);
      await env.DB.prepare("UPDATE sends SET blob = NULL, views_left = 0, opened_at = ?, created_at = ? WHERE id = ?").bind(at, at, stored.id).run();
      spent.push(stored.id);
    }
    type Page = { sends: SendSummary[]; next: string | null };
    const first = (await (await sender.request("/sends", {}, env)).json()) as Page;
    expect(first.sends[0]).toMatchObject({ id: live.stored.id, state: "waiting" });
    expect(first.sends).toHaveLength(1 + SENT_PAGE);
    expect(first.next).not.toBeNull();

    const second = (await (await sender.request(`/sends?cursor=${encodeURIComponent(first.next!)}`, {}, env)).json()) as Page;
    expect(second.sends).toHaveLength(3);
    expect(second.next).toBeNull();
    expect(second.sends.every((s) => s.state === "opened")).toBe(true);
    const seen = [...first.sends.slice(1), ...second.sends].map((s) => s.id);
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen].sort()).toEqual([...spent].sort());

    expect((await sender.request("/sends?cursor=nonsense", {}, env)).status).toBe(400);
  });
});
