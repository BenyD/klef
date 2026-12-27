import { Action, EmailLayout, type EmailBase, Note, Para, Title } from "./layout.tsx";

export interface TeamInviteProps extends EmailBase {
  inviterName: string;
  teamName: string;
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
      preview="Share env files with your team, end-to-end encrypted."
    >
      <Title>Join {p.teamName} on Klef</Title>
      <Para>{p.inviterName} invited you to share env files.</Para>
      <Action href={p.inviteUrl}>Accept invite</Action>
      <Note>
        Expires in {p.expiresInDays} {p.expiresInDays === 1 ? "day" : "days"}. Not expecting this? You can ignore it.
      </Note>
    </EmailLayout>
  );
}

TeamInvite.PreviewProps = {
  inviterName: "Beny Dishon",
  teamName: "Acme",
  inviteUrl: "https://klef.sh/invite/C4_wj-9OTqYo2mGI1ULKqn9URXeNJr",
  expiresInDays: 7,
  origin: "https://klef.sh",
} satisfies TeamInviteProps;
