// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Shared by the web app's and the Worker's error reporting (web/lib/telemetry.ts,
// api/telemetry.ts): what an error message may say once it leaves Klef.

/** Anything in free text that could be a secret: long runs of key-ish characters. */
export function scrubText(text: string): string {
  return text.replace(/[A-Za-z0-9_\-+/=.]{20,}/g, "[redacted]");
}
