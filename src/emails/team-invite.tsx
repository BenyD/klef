import { Action, Details, EmailLayout, type EmailBase, Fallback, Note, Para, Title } from "./layout.tsx";

export interface TeamInviteProps extends EmailBase {
  inviterName: string;
  teamName: string;
  /** "Developer", "Read only" or "Admin". */
  access: string;
  /** What that access covers, e.g. "Edits every environment except production". */
  accessDetail: string;
  inviteUrl: string;
  expiresInDays: number;
}

export const teamInviteSubject = (p: Pick<TeamInviteProps, "inviterName" | "teamName">) =>
  `${p.inviterName} invited you to ${p.teamName} on Klef`;

/** Sent to the invited address when an admin invites it. */
export default function TeamInvite(p: TeamInviteProps) {
  return (
    <EmailLayout
      origin={p.origin}
      context="Invite"
      preview="Share env files with your team, end-to-end encrypted."
      footer="Not expecting this? You can ignore it."
    >
      <Title>Join {p.teamName} on Klef</Title>
      <Para>{p.inviterName} invited you to share env files, end-to-end encrypted.</Para>
      <Details
        rows={[
          { label: "Workspace", value: p.teamName },
          { label: "Your access", value: p.access, note: p.accessDetail },
          { label: "Expires", value: `In ${p.expiresInDays} ${p.expiresInDays === 1 ? "day" : "days"}` },
        ]}
      />
      <Action href={p.inviteUrl}>Accept invite</Action>
      <Fallback href={p.inviteUrl} />
      <Note>This invite only works for your email address. Once you join, an admin gives you access to the files.</Note>
    </EmailLayout>
  );
}

TeamInvite.PreviewProps = {
  inviterName: "Beny Dishon",
  teamName: "Acme",
  access: "Developer",
  accessDetail: "Edits every environment except production",
  inviteUrl: "https://klef.sh/invite/C4_wj-9OTqYo2mGI1ULKqn9URXeNJr",
  expiresInDays: 7,
  origin: "https://klef.sh",
} satisfies TeamInviteProps;
