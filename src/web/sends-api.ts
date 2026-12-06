import type { SendSummary } from "../shared/api-types.ts";
import type { StoredSend } from "../shared/send.ts";
import { apiFetch } from "./api-fetch.ts";

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(url, init);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Request failed (${res.status})`);
  }
  return res.json();
}

export { DEFAULT_SEND_EXPIRY, SEND_EXPIRY_OPTIONS } from "../shared/send.ts";

export const uploadSend = (stored: StoredSend, expiresIn: number, views: number) =>
  req<{ id: string; expiresAt: string }>("/api/sends", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...stored, expiresIn, views }),
  });

/** A page of the Sent list; pass the last page's `next` for the one after. */
export const listSends = (cursor?: string) =>
  req<{ sends: SendSummary[]; next: string | null }>(cursor ? `/api/sends?cursor=${encodeURIComponent(cursor)}` : "/api/sends");

export const revokeSend = (id: string) => req(`/api/sends/${encodeURIComponent(id)}`, { method: "DELETE" });

/** What a recipient sees before Reveal. */
export interface SendStatus {
  expiresAt: string;
  viewsLeft: number;
  passphrase: boolean;
}

export type SendStatusResult = { ok: true; status: SendStatus } | { ok: false; gone: boolean; message: string };

/**
 * Whether a link still opens, without spending a view. `gone` is true only
 * when the server said so; a network failure leaves Reveal to try anyway.
 */
export async function sendStatus(id: string): Promise<SendStatusResult> {
  try {
    const res = await fetch(`/api/s/${encodeURIComponent(id)}`, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
    const body = (await res.json().catch(() => null)) as (SendStatus & { error?: string }) | null;
    if (res.ok && body) return { ok: true, status: { expiresAt: body.expiresAt, viewsLeft: body.viewsLeft, passphrase: body.passphrase } };
    return { ok: false, gone: res.status === 404, message: body?.error ?? "This link could not be checked." };
  } catch {
    return { ok: false, gone: false, message: "This link could not be checked." };
  }
}

/** A send as opened: the ciphertext, and how many opens remain after this one. */
export type OpenedSend = StoredSend & { viewsLeft?: number };

/** Spend one view and get the ciphertext. Public: the recipient needs no account. */
export async function openStoredSend(id: string): Promise<OpenedSend> {
  const res = await fetch(`/api/s/${encodeURIComponent(id)}/open`, { method: "POST", credentials: "omit", referrerPolicy: "no-referrer" });
  const body = (await res.json().catch(() => null)) as (OpenedSend & { error?: string }) | null;
  if (!res.ok || !body) throw new Error(body?.error ?? "This link could not be opened.");
  return {
    id: body.id,
    blob: body.blob,
    ...(body.kdfParams ? { kdfParams: body.kdfParams } : {}),
    ...(typeof body.viewsLeft === "number" ? { viewsLeft: body.viewsLeft } : {}),
  };
}
