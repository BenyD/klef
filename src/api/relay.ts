// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The web app's analytics go through klef.sh (/api/relay/*) instead of
// straight to eu.i.posthog.com, so a blocklist that drops PostHog's hostname
// does not drop Klef's error reports with it. Same origin, so no CSP or CORS
// change either.
//
// The relay forwards the body and the few headers PostHog reads, nothing
// else: never klef.sh's cookies (the Better Auth session rides on every
// same-origin request) and never the visitor's address. PostHog sees
// Cloudflare's, and discards even that (project setting: Discard client IP).
// Only klef.sh relays; a self-hosted server answers 404, as it sends PostHog
// nothing.

import { Hono } from "hono";
import { isSelfHosted } from "./self-hosted.ts";

export const RELAY_PREFIX = "/api/relay";
const INGEST = "https://eu.i.posthog.com";
const ASSETS = "https://eu-assets.i.posthog.com";

/** Headers that may leave: what PostHog needs to decode the body. */
const FORWARD = ["content-type", "content-encoding", "user-agent"];

/** Where a relayed path goes upstream. Pure, for tests. */
export function upstreamUrl(requestUrl: string): string {
  const url = new URL(requestUrl);
  const path = url.pathname.slice(RELAY_PREFIX.length) || "/";
  const host = path.startsWith("/static/") || path.startsWith("/array/") ? ASSETS : INGEST;
  return `${host}${path}${url.search}`;
}

/** The headers sent upstream. Pure, for tests. */
export function upstreamHeaders(incoming: Headers): Headers {
  const out = new Headers();
  for (const name of FORWARD) {
    const value = incoming.get(name);
    if (value) out.set(name, value);
  }
  return out;
}

export const relay = new Hono<{ Bindings: Env }>();

relay.all("/*", async (c) => {
  if (isSelfHosted(c.env) || new URL(c.req.url).hostname !== "klef.sh") {
    return c.json({ ok: false, error: "Not found" }, 404);
  }
  const method = c.req.method;
  const hasBody = method !== "GET" && method !== "HEAD";
  const upstream = await fetch(upstreamUrl(c.req.url), {
    method,
    headers: upstreamHeaders(c.req.raw.headers),
    body: hasBody ? c.req.raw.body : undefined,
  });
  // PostHog's own response, minus anything that would set state on klef.sh.
  const headers = new Headers(upstream.headers);
  headers.delete("set-cookie");
  return new Response(upstream.body, { status: upstream.status, headers });
});
