import type { SendSummary } from "../../shared/api-types.ts";
import { relativeTime } from "./format-time.ts";

// The Sent list's rows, worked out here so they are tested without a dialog.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "in 22 hours": how long until a future moment, the short way. */
export function untilTime(date: Date, now = new Date()): string {
  const delta = date.getTime() - now.getTime();
  if (delta < MINUTE) return "in under a minute";
  if (delta < HOUR) {
    const m = Math.round(delta / MINUTE);
    return `in ${m} ${m === 1 ? "minute" : "minutes"}`;
  }
  if (delta < DAY) {
    const h = Math.round(delta / HOUR);
    return `in ${h} ${h === 1 ? "hour" : "hours"}`;
  }
  const d = Math.round(delta / DAY);
  return `in ${d} ${d === 1 ? "day" : "days"}`;
}

/**
 * "today at 14:32", "tomorrow at 09:00" or "Sat 15 Nov at 14:32": when a
 * link stops working, exact enough to plan around.
 */
export function expiryTime(date: Date, now = new Date(), locale?: string): string {
  const time = date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(date) - day(now)) / DAY);
  if (days === 0) return `today at ${time}`;
  if (days === 1) return `tomorrow at ${time}`;
  const opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" };
  if (date.getFullYear() !== now.getFullYear()) opts.year = "numeric";
  return `${date.toLocaleDateString(locale, opts).replace(",", "")} at ${time}`;
}

/** "Opens once" or "Opens 3 times". */
export function opensLabel(views: number): string {
  return views === 1 ? "Opens once" : `Opens ${views} times`;
}

const ago = (iso: string, now: Date) => {
  const text = relativeTime(new Date(iso), now);
  return text === "Just now" ? "just now" : text;
};

/** One line under a sent link: what happened to it, and when. */
export function sentDetail(s: SendSummary, now = new Date()): string {
  const opens = s.views > 1 ? `, ${s.viewsLeft} of ${s.views} opens left` : "";
  if (s.state === "waiting") return `Sent ${ago(s.createdAt, now)}, expires ${untilTime(new Date(s.expiresAt), now)}${opens}`;
  if (s.state === "opened") return `Opened ${ago(s.openedAt ?? s.createdAt, now)}`;
  if (s.state === "expired") {
    return `Expired ${ago(s.expiresAt, now)}, ${s.openedAt ? `last opened ${ago(s.openedAt, now)}` : "never opened"}`;
  }
  return `Revoked, sent ${ago(s.createdAt, now)}`;
}

/** Waiting links first, then the rest, each newest first as the server sends them. */
export function splitSent(list: readonly SendSummary[]): { waiting: SendSummary[]; earlier: SendSummary[] } {
  return { waiting: list.filter((s) => s.state === "waiting"), earlier: list.filter((s) => s.state !== "waiting") };
}

// What each link was, by name, kept in this browser only: the server never
// learns which key was sent. Best effort, like any per-device convenience.
const LABELS_KEY = "klef.sendLabels";

export function rememberSendLabel(id: string, label: string): void {
  try {
    const labels = JSON.parse(localStorage.getItem(LABELS_KEY) ?? "{}") as Record<string, string>;
    labels[id] = label;
    localStorage.setItem(LABELS_KEY, JSON.stringify(labels));
  } catch {
    // No storage (private window): the row just has no name.
  }
}

export function sendLabels(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(LABELS_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}
