// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Product analytics and error tracking (PostHog, EU cloud), on klef.sh only:
// a self-hosted server never loads it.
//
// What it may see is decided here, before anything leaves the browser:
// - Public pages (home, compare, the docs...) get page views, clicks,
//   heatmaps and session replay.
// - The app gets page views and errors only, and every URL in it is reduced
//   to "/:app", so no workspace, project or file name goes out.
// - A send link (/s/...) carries its decryption key in the URL, so PostHog
//   is never loaded there, and nothing is sent while one is open.
// - URLs lose their fragment and every query parameter but utm_*, so an
//   invite token or a CLI sign-in code never reaches PostHog either.
// - Error messages are scrubbed of anything shaped like a key or token.
// Session replay is also limited to public pages in the PostHog project's
// own settings (URL blocklist), as a second guard.

import type { CaptureResult, PostHog } from "posthog-js/dist/module.full.no-external";
import { scrubText } from "../../shared/telemetry-scrub.ts";

export { scrubText };

const TOKEN = "phc_DbxviP5p7DuZu7wFwGaLtu8LHEGZf7jfiED5Lr5kvQUd";
// Events go through klef.sh (src/api/relay.ts), so a blocklist that drops
// PostHog's own hostname does not drop them.
const API_HOST = "https://klef.sh/api/relay";
const UI_HOST = "https://eu.posthog.com";
const HOST = "klef.sh";

/** The pages anyone can see: the prerendered marketing routes, plus /docs (below). */
const PUBLIC_PATHS = new Set([
  "/",
  "/compare",
  "/contact",
  "/security",
  "/terms",
  "/privacy",
  "/about",
]);

function normalPath(pathname: string): string {
  return pathname.replace(/\/+$/, "") || "/";
}

export function isPublicPath(pathname: string): boolean {
  const path = normalPath(pathname);
  // The docs site (docs-site/) loads this same module, so its pages count
  // as public too: they hold nothing but the published docs.
  return PUBLIC_PATHS.has(path) || path === "/docs" || path.startsWith("/docs/");
}

/** A send link: the page whose URL holds a decryption key. */
export function isSendPath(pathname: string): boolean {
  return normalPath(pathname).startsWith("/s/");
}

/**
 * A URL as PostHog may record it: no fragment, only utm_* parameters, and
 * any page that isn't public reduced to "/:app".
 */
export function scrubUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "";
  }
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (!key.startsWith("utm_")) url.searchParams.delete(key);
  }
  if (url.hostname === HOST && !isPublicPath(url.pathname)) {
    url.pathname = "/:app";
    url.search = "";
  }
  return url.toString();
}

const URL_PROPS = ["$current_url", "$referrer", "$initial_current_url", "$initial_referrer", "$session_entry_url"];
const PATH_PROPS = ["$pathname", "$initial_pathname", "$session_entry_pathname"];

/**
 * Events only a public page may send: they carry clicks, text or the page
 * itself. Web vitals are harmless, but inside the app only page views and
 * errors go out, as the privacy policy says.
 */
const PUBLIC_ONLY = new Set([
  "$autocapture",
  "$$heatmap",
  "$snapshot",
  "$rageclick",
  "$dead_click",
  "$copy_autocapture",
  "$web_vitals",
]);

/**
 * PostHog's before_send: returns the event as it may leave, or null to drop
 * it. Pure, so the rules above are tested without a browser.
 */
export function scrubEvent(event: CaptureResult | null): CaptureResult | null {
  if (!event) return null;
  const props = { ...event.properties };
  const page = typeof props.$current_url === "string" ? props.$current_url : "";
  let pathname = "/:app";
  try {
    pathname = new URL(page).pathname;
  } catch {
    // No page: treat it as the app.
  }
  if (isSendPath(pathname)) return null;
  if (PUBLIC_ONLY.has(event.event) && !isPublicPath(pathname)) return null;

  for (const key of URL_PROPS) {
    if (typeof props[key] === "string" && props[key] !== "$direct") props[key] = scrubUrl(props[key]);
  }
  for (const key of PATH_PROPS) {
    if (typeof props[key] === "string") props[key] = isPublicPath(props[key]) ? normalPath(props[key]) : "/:app";
  }
  if (Array.isArray(props.$exception_list)) {
    props.$exception_list = props.$exception_list.map((e: { value?: unknown }) =>
      typeof e?.value === "string" ? { ...e, value: scrubText(e.value) } : e,
    );
  }
  if (typeof props.$exception_message === "string") props.$exception_message = scrubText(props.$exception_message);
  if (typeof props.$el_text === "string" && !isPublicPath(pathname)) delete props.$el_text;
  return { ...event, properties: props };
}

let client: PostHog | null = null;

/** Load PostHog, on klef.sh only and never on a send link. Safe to call twice. */
export async function startTelemetry(): Promise<void> {
  if (client || typeof window === "undefined") return;
  if (window.location.hostname !== HOST || isSendPath(window.location.pathname)) return;
  // The full, no-external build: the recorder and exception capture are
  // bundled in this chunk, so the page loads no script from PostHog's
  // servers. Only events go there.
  const { default: posthog } = await import("posthog-js/dist/module.full.no-external");
  posthog.init(TOKEN, {
    api_host: API_HOST,
    ui_host: UI_HOST,
    // Anonymous: no one is identified, so no person profiles. And nothing is
    // stored on the device (no cookie, no localStorage): the id lives in
    // memory for one page load, so no consent banner is needed. A reload
    // counts as a new visitor and starts a new replay.
    person_profiles: "identified_only",
    persistence: "memory",
    // Page views are sent by trackPage on each route, with scrubbed URLs.
    capture_pageview: false,
    capture_pageleave: true,
    capture_exceptions: true,
    // Replay starts and stops per route, in trackPage.
    disable_session_recording: true,
    session_recording: { maskAllInputs: true },
    disable_surveys: true,
    disable_external_dependency_loading: true,
    before_send: scrubEvent,
  });
  client = posthog;
  trackPage(window.location.pathname);
}

/** Call on every route change: a page view, and replay on public pages only. */
export function trackPage(pathname: string): void {
  if (!client) return;
  if (isSendPath(pathname)) {
    client.stopSessionRecording();
    return;
  }
  if (isPublicPath(pathname)) client.startSessionRecording();
  else client.stopSessionRecording();
  client.capture("$pageview");
}

/** Report an error React caught (it never reaches window.onerror). */
export function reportError(error: unknown, extra?: Record<string, unknown>): void {
  client?.captureException(error, extra);
}
