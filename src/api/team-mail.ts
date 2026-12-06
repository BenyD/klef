// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Which team emails go to whom (src/emails holds what they say). Each builder
// reads only names, emails and access from D1, never a key or a value, and
// returns the mails for src/api/mail.ts to send after the response.

import { createElement } from "react";
import type { Mail } from "./mail.ts";
import { accessDetail, accessLabel } from "../shared/access-labels.ts";
import type { MemberPreset, TeamRole } from "../shared/team-roles.ts";
import { workspaceSlug } from "../shared/slug.ts";
import TeamInvite, { teamInviteSubject } from "../emails/team-invite.tsx";
import MemberJoined, { memberJoinedSubject } from "../emails/member-joined.tsx";
import AccessGiven, { accessGivenSubject } from "../emails/access-given.tsx";
import MemberLeft, { memberLeftSubject } from "../emails/member-left.tsx";

/** klef.sh, or whatever origin this deployment serves the app on. */
export const appOrigin = (env: Env) => env.BETTER_AUTH_URL.replace(/\/+$/, "");

interface Team {
  id: string;
  name: string;
  url: string;
}

async function teamOf(env: Env, teamId: string): Promise<Team | null> {
  const row = await env.DB.prepare("SELECT id, name FROM workspaces WHERE id = ?").bind(teamId).first<{ id: string; name: string }>();
  return row ? { ...row, url: `${appOrigin(env)}/${workspaceSlug(row.name, row.id)}` } : null;
}

const nameOf = async (env: Env, userId: string) =>
  (await env.DB.prepare("SELECT name, email FROM user WHERE id = ?").bind(userId).first<{ name: string; email: string }>()) ?? null;

/** The owner and admins of a team, except `exceptUserId`. */
async function adminsOf(env: Env, teamId: string, exceptUserId: string) {
  return (
    await env.DB.prepare(
      `SELECT u.id, u.name, u.email FROM workspace_members m JOIN user u ON u.id = m.user_id
       WHERE m.workspace_id = ? AND m.role IN ('owner', 'admin') AND m.user_id <> ?`,
    )
      .bind(teamId, exceptUserId)
      .all<{ id: string; name: string; email: string }>()
  ).results;
}

/** One email per new invite, with the link only that address can use. */
export async function inviteMails(
  env: Env,
  p: { teamId: string; inviterId: string; role: TeamRole; preset: MemberPreset; invites: { email: string; token: string }[]; days: number },
): Promise<Mail[]> {
  const [team, inviter] = await Promise.all([teamOf(env, p.teamId), nameOf(env, p.inviterId)]);
  if (!team || !inviter) return [];
  const origin = appOrigin(env);
  return p.invites.map((i) => {
    const props = {
      origin,
      inviterName: inviter.name || inviter.email,
      teamName: team.name,
      access: accessLabel(p.role, p.preset),
      accessDetail: accessDetail(p.role, p.preset),
      inviteUrl: `${origin}/invite/${i.token}`,
      expiresInDays: p.days,
    };
    return { to: i.email, subject: teamInviteSubject(props), email: createElement(TeamInvite, props) };
  });
}

/** Tells the owner and admins someone joined, since only their browsers can give keys. */
export async function joinedMails(env: Env, p: { teamId: string; userId: string; role: TeamRole; preset: MemberPreset }): Promise<Mail[]> {
  const [team, member, admins] = await Promise.all([teamOf(env, p.teamId), nameOf(env, p.userId), adminsOf(env, p.teamId, p.userId)]);
  if (!team || !member) return [];
  const props = {
    origin: appOrigin(env),
    memberName: member.name || member.email,
    memberEmail: member.email,
    teamName: team.name,
    access: accessLabel(p.role, p.preset),
    teamUrl: team.url,
  };
  return admins.map((a) => ({ to: a.email, subject: memberJoinedSubject(props), email: createElement(MemberJoined, props) }));
}

/** Tells each member who just got their first keys in a team which environments they can open. */
export async function accessGivenMails(env: Env, p: { teamId: string; adminId: string; environments: Map<string, Set<string>> }): Promise<Mail[]> {
  if (p.environments.size === 0) return [];
  const [team, admin] = await Promise.all([teamOf(env, p.teamId), nameOf(env, p.adminId)]);
  if (!team || !admin) return [];
  const mails: Mail[] = [];
  for (const [userId, envs] of p.environments) {
    const member = await nameOf(env, userId);
    if (!member) continue;
    const props = {
      origin: appOrigin(env),
      adminName: admin.name || admin.email,
      teamName: team.name,
      environments: [...envs].map((e) => e || "files without an environment").sort(),
      teamUrl: team.url,
    };
    mails.push({ to: member.email, subject: accessGivenSubject(props), email: createElement(AccessGiven, props) });
  }
  return mails;
}

/** Tells the owner and admins someone left or was removed, and what they could read, by name only. */
export async function leftMails(
  env: Env,
  p: { teamId: string; userId: string; actorId: string; how: "removed" | "left"; wasAdmin: boolean; held: { environment: string }[] },
): Promise<Mail[]> {
  const [team, member, admins] = await Promise.all([teamOf(env, p.teamId), nameOf(env, p.userId), adminsOf(env, p.teamId, p.userId)]);
  if (!team || !member) return [];
  const envs = [...new Set(p.held.map((h) => h.environment || "files without an environment"))].sort();
  const couldRead = p.wasAdmin
    ? "Every project and environment, as an admin"
    : envs.length
      ? `${envs.join(", ")}`
      : "Nothing yet. They had no keys";
  const props = {
    origin: appOrigin(env),
    memberName: member.name || member.email,
    teamName: team.name,
    how: p.how,
    couldRead,
    // An admin removing someone rotates their keys from the same screen; a
    // member leaving on their own waits for the next admin to open the team.
    rotated: p.how === "removed",
    teamUrl: team.url,
  };
  // The admin who removed them already knows; everyone else hears.
  return admins
    .filter((a) => a.id !== p.actorId)
    .map((a) => ({ to: a.email, subject: memberLeftSubject(props), email: createElement(MemberLeft, props) }));
}
