// SPDX-License-Identifier: AGPL-3.0-or-later
//
// When each key last changed in a vault file, worked out from its saved
// versions. `klef audit --vault` sets that against when a deploy platform's
// copy was last set: a key changed in the vault after the platform's copy was
// set is likely stale there. Dates only; no value leaves this function.

import { rawValueOf } from "./set-key.ts";

export interface KeyHistory {
  /** The ISO time each key got the value it has now; null when it can't be told. */
  changedAt: Map<string, string | null>;
  /** Keys whose value is the same in every version given: older versions could move their date back. */
  open: string[];
}

/**
 * For each of `keys`, the time of the oldest version in the newest unbroken
 * run of versions that give it its current value. `history` is newest first.
 * A key the newest version doesn't have gets null. A key whose run reaches
 * the end of `history` is `open`; with `complete` (there are no older
 * versions) its date is that oldest version's, otherwise null.
 */
export function keyChangeTimes(
  history: readonly { createdAt: string; text: string }[],
  keys: readonly string[],
  complete: boolean,
): KeyHistory {
  const changedAt = new Map<string, string | null>();
  const open: string[] = [];
  const newest = history[0];
  for (const key of keys) {
    const current = newest ? rawValueOf(newest.text, key) : null;
    if (current === null) {
      changedAt.set(key, null);
      continue;
    }
    let since = newest!.createdAt;
    let broke = false;
    for (const version of history.slice(1)) {
      if (rawValueOf(version.text, key) !== current) {
        broke = true;
        break;
      }
      since = version.createdAt;
    }
    if (broke || complete) changedAt.set(key, since);
    else {
      changedAt.set(key, null);
      open.push(key);
    }
  }
  return { changedAt, open };
}

/** A platform's copy is stale when the vault changed more than a minute after it was set. */
export const STALE_SLACK_MS = 60_000;

/** Whether a key changed in the vault after the platform's copy was set. */
export function changedAfter(vaultChangedAt: string | null, platformSetAt: number | null): boolean {
  if (vaultChangedAt === null || platformSetAt === null) return false;
  return Date.parse(vaultChangedAt) - platformSetAt > STALE_SLACK_MS;
}
