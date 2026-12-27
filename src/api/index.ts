import { Hono } from "hono";
import { createAuth } from "./auth.ts";
import { requireAuth, requireSession, type AuthVariables } from "./middleware.ts";
import { vault } from "./vault.ts";
import { structure } from "./structure.ts";
import { icon } from "./icon.ts";
import { currentToken, tokens } from "./tokens.ts";
import { device } from "./device.ts";
import { keys } from "./keys.ts";
import { teams } from "./teams.ts";
import { members } from "./members.ts";
import { moves } from "./moves.ts";
import { share } from "./share.ts";
import { openSend, sends } from "./sends.ts";

import { HTTPException } from "hono/http-exception";

const app = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

// Better Auth owns every /api/auth/* route: Google OAuth, session, passkey, etc.
// Instantiated per request because the D1 binding comes from `c.env`.
app.on(["GET", "POST"], "/api/auth/*", (c) => createAuth(c.env).handler(c.req.raw));

// Smoke route: proves SPA -> Worker -> D1 connectivity.
app.get("/api/health", async (c) => {
  const row = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM health_check",
  ).first<{ n: number }>();

  return c.json({
    ok: true,
    service: "klef",
    db: { reachable: true, healthChecks: row?.n ?? 0 },
    time: new Date().toISOString(),
  });
});

// Session-gated route — the canonical "API gates on session" example.
app.get("/api/me", requireAuth, (c) =>
  c.json({ ok: true, user: c.get("user") }),
);

// Vault key material (wrapped DEKs + KDF params). Gated here so the route
// module can be unit-tested with a stub session; both the bare path and
// subpaths require auth.
app.use("/api/vault", requireAuth);
app.use("/api/vault/*", requireAuth);
// Tokens may *read* key material — the CLI needs the wrapped DEK to unlock
// locally — but may not write it. Scoping to the mutating methods (rather than
// a path list) keeps this deny-by-default: a vault route added later is
// browser-only from the moment it exists, without anyone remembering to gate it.
// Note `/api/vault/*` also matches the bare `/api/vault`, so GET must not be
// listed here.
app.on(
  ["POST", "PUT", "PATCH", "DELETE"],
  ["/api/vault", "/api/vault/*"],
  requireSession,
);
app.route("/api/vault", vault);

// Navigation structure (workspaces / projects / env files). Gate each resource
// prefix (not all of /api, so unknown paths still hit the 404 below); the route
// module itself is auth-free so it can be unit-tested with a stub session.
for (const prefix of ["/api/tree", "/api/workspaces", "/api/projects", "/api/files", "/api/invites"]) {
  app.use(prefix, requireAuth);
  app.use(`${prefix}/*`, requireAuth);
}
// Deleting workspaces, projects, or files stays browser-only. Nothing in the
// CLI or MCP surface needs it, and a leaked token should not be able to
// destroy data — only to read and add versions.
for (const prefix of ["/api/workspaces", "/api/projects", "/api/files"]) {
  app.on("DELETE", `${prefix}/:id`, requireSession);
}
// Team keys live under the same prefixes, so the same gates apply. Their
// paths do not overlap structure's.
app.route("/api", teams);
app.route("/api", members);
app.route("/api", moves);
app.route("/api", share);
app.route("/api", structure);

// The caller's sharing keypair. Tokens may read it and create it (a CLI-only
// user must be invitable); pins are browser-only.
app.use("/api/keys", requireAuth);
app.use("/api/keys/*", requireAuth);
app.on("PUT", "/api/keys/me/pins", requireSession);
app.route("/api/keys", keys);

// Personal access tokens for the CLI and MCP server. Session-only by design: a
// token that could mint or revoke tokens would survive its own revocation.
app.use("/api/tokens", requireAuth, requireSession);
app.use("/api/tokens/*", requireAuth, requireSession);
app.route("/api/tokens", tokens);
// ...except revoking the token making the request, for `klef logout`.
app.use("/api/cli/token", requireAuth);
app.route("/api/cli/token", currentToken);

// CLI browser sign-in. Starting a login and polling for its result are open
// by necessity: the CLI has no credentials yet. Reading whose request a code
// belongs to, and approving or denying it, need a real browser session - never
// an access token, or a leaked one could authorise its own successors.
app.use("/api/cli/device/pending/*", requireAuth, requireSession);
app.use("/api/cli/device/approve", requireAuth, requireSession);
app.route("/api/cli/device", device);

// One-time sends. The sender's side needs an account; opening one does not,
// since the recipient may have none. The 128-bit id is what keeps an open
// from being guessed.
app.use("/api/sends", requireAuth);
app.use("/api/sends/*", requireAuth);
app.route("/api/sends", sends);
app.route("/api/s", openSend);

// The recipient's page for a send. Served by the Worker (run_worker_first)
// so it carries headers the app shell does not need: no referrer, never
// cached, not indexed, and a CSP that allows only this origin's scripts plus
// the shell's own inline theme script, by hash.
app.get("/s/:id", async (c) => {
  // Any unknown path gets the SPA shell (not_found_handling).
  const shell = await c.env.ASSETS.fetch(new URL(c.req.path, c.req.url));
  const { hostname } = new URL(c.req.url);
  const local = hostname === "localhost" || hostname === "127.0.0.1";
  const html = await shell.text();
  const hashes: string[] = [];
  // Every inline script the shell carries (no src), whatever its attributes:
  // the theme script, and in development Vite's injected preamble.
  for (const m of html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(m[1]));
    hashes.push(`'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`);
  }
  return c.html(html, 200, {
    "Content-Security-Policy": [
      "default-src 'self'",
      // wasm-unsafe-eval lets Argon2 (hash-wasm) compile for a passphrase;
      // it does not allow eval or new Function.
      // On localhost, `pnpm dev` adds Vite's preamble after this hashes the
      // shell, so local development allows inline scripts; served anywhere
      // else, only the hashed ones run.
      `script-src 'self' 'wasm-unsafe-eval' ${local ? "'unsafe-inline'" : hashes.join(" ")}`.trim(),
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      // The build inlines small font files as data: URLs.
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'none'",
    ].join("; "),
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
  });
});

// Favicon discovery for project icons (server-side because of CORS).
app.use("/api/icon", requireAuth);
app.route("/api/icon", icon);

// Any other /api path we haven't defined.
app.all("/api/*", (c) => c.json({ ok: false, error: "Not found" }, 404));

// Agent/crawler discovery probes (routed here via run_worker_first) get an
// honest 404 instead of the SPA shell, which scanners read as a soft-404.
app.all("/.well-known/*", (c) => c.json({ ok: false, error: "Not found" }, 404));

// Agents guess /llms-full.txt at the root; the whole-site Markdown lives with
// the docs, which are the content worth reading in one fetch.
app.on(["GET", "HEAD"], "/llms-full.txt", (c) => c.redirect("/docs/llms-full.txt", 301));

/**
 * A redirect to /app when the request carries a valid session, else null. The
 * session is checked, not just the cookie's presence: a dead cookie would send
 * its owner to sign-in and never let them see the landing page. The landing
 * page must not depend on the database, so a failed check shows it.
 */
async function redirectSignedIn(env: Env, req: Request): Promise<Response | null> {
  if (!req.headers.get("cookie")?.includes("session_token=")) return null;
  try {
    const { headers, response } = await createAuth(env).api.getSession({
      headers: req.headers,
      returnHeaders: true,
    });
    if (!response) return null;
    const res = new Response(null, {
      status: 302,
      headers: { Location: "/app", "Cache-Control": "no-store" },
    });
    // The check may have renewed the session; pass its cookies on.
    for (const cookie of headers.getSetCookie()) res.headers.append("set-cookie", cookie);
    return res;
  } catch (err) {
    console.error(err);
    return null;
  }
}

// The landing page. index.html is the bare app shell that /app, workspace URLs
// and unknown paths fall back to (no landing markup to parse and throw away),
// so the prerendered landing lives in home.html and "/" is routed here
// (run_worker_first) to serve it. If there's no home.html, as under `pnpm dev`,
// serve whatever the assets have for "/". Someone already signed in goes to
// the dashboard instead.
app.on(["GET", "HEAD"], "/", async (c) => {
  const signedIn = await redirectSignedIn(c.env, c.req.raw);
  if (signedIn) return signedIn;
  const home = await c.env.ASSETS.fetch(new URL("/home", c.req.url), {
    method: c.req.method,
  });
  return home.ok ? home : c.env.ASSETS.fetch(c.req.raw);
});

// The Worker: requests go to the app. `request` stays for tests, which call
// the app directly.
// Unhandled errors are logged (Workers observability). The response is
// Hono's own.
app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  return c.text("Internal Server Error", 500);
});

export default {
  fetch: app.fetch,
  request: app.request,
};
