import type { TeamMember } from "../../shared/api-types.ts";
import type { MemberPreset } from "../../shared/team-roles.ts";

export { ACCESS_CHOICES, accessDetail, accessLabel, type AccessChoice } from "../../shared/access-labels.ts";
import type { AccessChoice } from "../../shared/access-labels.ts";

/** The API body for an access choice: admins pair with the admin preset. */
export function choiceToAccess(choice: AccessChoice): { role: "admin" | "member"; preset: MemberPreset } {
  return choice === "admin" ? { role: "admin", preset: "admin" } : { role: "member", preset: choice };
}

/** The invite link for a token, on this origin. */
export function inviteUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/invite/${token}`;
}

/** When an invite stops working, said the short way: "expires in 7 days". */
export function inviteExpiry(expiresAt: string, now: number): string {
  const days = Math.ceil((Date.parse(expiresAt) - now) / 86_400_000);
  if (days <= 0) return "expired";
  if (days === 1) return "expires tomorrow";
  return `expires in ${days} days`;
}

/** Split a pasted list of emails (commas, spaces, new lines), lower-cased and unique. */
export function parseEmails(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
}

/**
 * Whether a member is still waiting for an admin's browser to give them
 * keys: no sharing key yet (they have not unlocked since accepting), or a
 * grant or the workspace key not wrapped to them yet.
 */
export function waitingFor(member: TeamMember): "sharing-key" | "access" | null {
  if (member.role === "owner") return null;
  if (!member.fingerprint) return "sharing-key";
  if (member.ready === false) return "access";
  if (member.grants?.some((g) => !g.ready)) return "access";
  return null;
}
