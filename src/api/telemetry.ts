// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Server errors to the same PostHog project as the web app (lib/telemetry.ts),
// on klef.sh only: a self-hosted server, or a local or test one, sends
// nothing. What goes is the route pattern ("/api/vault/:id"), never the path
// or a body, and the error's message with anything key-shaped scrubbed out.

import { isSelfHosted } from "./self-hosted.ts";
import { scrubText } from "../shared/telemetry-scrub.ts";

const TOKEN = "phc_DbxviP5p7DuZu7wFwGaLtu8LHEGZf7jfiED5Lr5kvQUd";
const CAPTURE = "https://eu.i.posthog.com/i/v0/e/";

export function shouldReport(env: Env, url: string): boolean {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return host === "klef.sh" && !isSelfHosted(env);
}

/** The PostHog event for a server error. Pure, for tests. */
export function serverErrorEvent(err: unknown, route: string, method: string) {
  const e = err instanceof Error ? err : new Error(String(err));
  return {
    api_key: TOKEN,
    event: "$exception",
    // One anonymous source: server errors aren't anyone's.
    distinct_id: "klef-worker",
    properties: {
      $exception_list: [
        {
          type: e.name,
          value: scrubText(e.message),
          mechanism: { handled: false, synthetic: false },
          stacktrace: { type: "raw", frames: [] },
        },
      ],
      $exception_level: "error",
      route,
      method,
      runtime: "worker",
      $process_person_profile: false,
    },
  };
}

/**
 * Product milestones the server counts: how many accounts, vaults, saved
 * files and CLI sign-ins there are, never whose. Each event gets a
 * fresh random id and no person profile, so PostHog cannot join two of them
 * to one account. Properties are a closed set of enums and booleans: no id,
 * name, email or anything from a request body.
 */
export type Milestone =
  | { event: "account_created" }
  | { event: "vault_created" }
  | { event: "file_saved"; client: "web" | "cli"; first_version: boolean; team: boolean }
  | { event: "cli_signed_in"; unlocked: boolean };

/** Whether this server counts milestones: klef.sh only, never a self-hosted or local one. */
export function shouldTrack(env: Env): boolean {
  return shouldReport(env, env.BETTER_AUTH_URL ?? "");
}

/** The PostHog event for a milestone. Pure, for tests. */
export function milestoneEvent(m: Milestone, id: string = crypto.randomUUID()) {
  const { event, ...props } = m;
  return {
    api_key: TOKEN,
    event,
    distinct_id: id,
    properties: { ...props, source: "server", $process_person_profile: false },
  };
}

/** Send a milestone. Never throws: counting must not break the request it counts. */
export async function trackMilestone(env: Env, m: Milestone): Promise<void> {
  if (!shouldTrack(env)) return;
  try {
    await fetch(CAPTURE, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(milestoneEvent(m)),
    });
  } catch {
    // Dropped, as an unreachable PostHog should be.
  }
}

/** trackMilestone after the response, where the request has an execution context. */
export function trackLater(c: { env: Env; readonly executionCtx: { waitUntil(p: Promise<unknown>): void } }, m: Milestone): void {
  const sent = trackMilestone(c.env, m);
  try {
    c.executionCtx.waitUntil(sent);
  } catch {
    // No execution context (tests): it still runs, unawaited.
  }
}

export async function reportServerError(env: Env, url: string, err: unknown, route: string, method: string): Promise<void> {
  if (!shouldReport(env, url)) return;
  try {
    await fetch(CAPTURE, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(serverErrorEvent(err, route, method)),
    });
  } catch {
    // Reporting must never be what breaks a request.
  }
}
