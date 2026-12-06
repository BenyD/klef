// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The link `klef ask NAME...` opens: the app, at one file, with the keys to
// fill in.
//
// A coding agent that needs secrets it doesn't have runs `klef ask` instead
// of asking the user to paste them into chat. The CLI opens this link; the
// app shows a page with only those keys, the agent's reason and, if it gave
// one, where to get them. The user types the values and saves; that writes a
// new version of the file through the ordinary encrypted save, and the CLI,
// polling the vault, sees the keys arrive. Nothing new is stored and no value
// travels anywhere but through that save.
//
// Shared so the CLI that writes the link and the app that reads it agree on
// what is in it. Everything in it is a plaintext name or the agent's own
// words; the reason is shown as text and the link only as an https link.

import { appendEntry, ENV_KEY_RE, parseEnvText, replaceEntryValue } from "./env-table.ts";

/** The reason is shown above the editor; long enough for a sentence, no more. */
export const MAX_ASK_REASON = 140;

/** Variable names are plaintext, but still capped: the page shows them. */
const MAX_ASK_NAME = 128;

/** One request asks for a handful of keys at most: a page, not a form. */
export const MAX_ASK_NAMES = 10;

/** Where to get the values: a dashboard URL, not a paragraph. */
const MAX_ASK_FROM = 300;

export interface AskLink {
  fileId: string;
  /** The keys asked for, in order, no repeats. */
  names: string[];
  reason: string | null;
  /** Where the values come from (an https URL), or null. */
  from: string | null;
}

/**
 * The reason as the app shows it: one line, no control characters, capped.
 * Null when nothing is left.
 */
export function cleanAskReason(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const flat = input
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (flat === "") return null;
  return [...flat].slice(0, MAX_ASK_REASON).join("");
}

export function isAskName(name: string): boolean {
  return name.length <= MAX_ASK_NAME && ENV_KEY_RE.test(name);
}

/**
 * The "where to get it" link as the app shows it: an https URL with no
 * credentials in it, capped. Null for anything else, so a link can never
 * be javascript: or point at a local file.
 */
export function cleanAskFrom(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const text = input.trim();
  if (text === "" || text.length > MAX_ASK_FROM) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return url.toString();
}

/** The path and query for an ask, under the app's origin. */
export function askLinkPath(link: AskLink): string {
  const query = new URLSearchParams({ file: link.fileId, ask: link.names.join(",") });
  const reason = cleanAskReason(link.reason);
  if (reason) query.set("reason", reason);
  const from = cleanAskFrom(link.from);
  if (from) query.set("from", from);
  return `/app?${query.toString()}`;
}

/** An ask from a URL's query, or null if there is none or it is malformed. */
export function parseAskLink(query: URLSearchParams): AskLink | null {
  const fileId = query.get("file");
  const ask = query.get("ask");
  if (!fileId || !ask) return null;
  const names = [...new Set(ask.split(","))];
  if (names.length > MAX_ASK_NAMES || !names.every(isAskName)) return null;
  return {
    fileId,
    names,
    reason: cleanAskReason(query.get("reason")),
    from: cleanAskFrom(query.get("from")),
  };
}

/**
 * A value as typed, written the way it should appear after `=`: bare when
 * that reads back the same in every loader, else quoted. Leading and
 * trailing whitespace is dropped (it is nearly always a paste slip).
 */
export function askRawValue(value: string): string {
  const v = value.trim();
  if (/^[A-Za-z0-9_./:@+=,%~^-]+$/.test(v)) return v;
  if (!v.includes("'")) return `'${v}'`;
  return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n")}"`;
}

/**
 * The file's text with each typed value set: an existing key has its last
 * assignment (the one loaders use) rewritten, a new one is appended. Only
 * those lines change. Empty values are left out, so a key can be skipped.
 */
export function applyAskValues(text: string, values: Readonly<Record<string, string>>): string {
  let next = text;
  for (const [name, value] of Object.entries(values)) {
    if (!isAskName(name) || value.trim() === "") continue;
    const raw = askRawValue(value);
    const last = parseEnvText(next)
      .filter((l) => l.kind === "entry" && l.key === name)
      .at(-1);
    next = last ? replaceEntryValue(next, last.index, raw) : appendEntry(next, name, raw);
  }
  return next;
}

/**
 * Whether `text` gives `name` a value: its last assignment (the one loaders
 * use) is there and not empty. An empty `KEY=`, `KEY=""` or `KEY=''` is still
 * waiting to be filled in.
 */
export function askAnswered(text: string, name: string): boolean {
  const last = parseEnvText(text)
    .filter((l) => l.kind === "entry" && l.key === name)
    .at(-1);
  if (!last || last.kind !== "entry") return false;
  const raw = last.value.trim();
  return raw !== "" && raw !== '""' && raw !== "''";
}
