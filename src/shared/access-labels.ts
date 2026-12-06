// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What team access is called and what it covers, in one place so the app
// (src/web/lib/team-labels.ts) and the emails (src/emails) say the same thing.

import type { MemberPreset, TeamRole } from "./team-roles.ts";

/** The access choices an inviter or admin picks from, in menu order. */
export type AccessChoice = "developer" | "read" | "admin";

export const ACCESS_CHOICES: { value: AccessChoice; label: string; detail: string }[] = [
  { value: "developer", label: "Developer", detail: "Edits every environment except production" },
  { value: "read", label: "Read only", detail: "Reads every environment except production" },
  { value: "admin", label: "Admin", detail: "Everything, including production and people" },
];

/** What a member's access is called in the UI. */
export function accessLabel(role: TeamRole, preset: MemberPreset): string {
  if (role === "owner") return "Owner";
  if (role === "admin") return "Admin";
  if (preset === "developer") return "Developer";
  if (preset === "read") return "Read only";
  return "Custom";
}

/** What a role lets someone do, in one short line, for every role a member can have. */
export function accessDetail(role: TeamRole, preset: MemberPreset): string {
  if (role === "owner") return "Pays for the team, and can do everything";
  if (role === "admin") return ACCESS_CHOICES.find((c) => c.value === "admin")!.detail;
  if (preset === "custom") return "Only the environments an admin chose";
  return ACCESS_CHOICES.find((c) => c.value === preset)?.detail ?? "";
}
