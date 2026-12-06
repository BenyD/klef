import { Action, EmailLayout, type EmailBase, Fact, Fallback, Para, Title } from "./layout.tsx";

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
      preview={`Join ${p.teamName} to share its env files, end to end encrypted.`}
      footer={`You get this because ${p.inviterName} invited this address. If you did not expect it, ignore it.`}
    >
      <Title>Join {p.teamName}</Title>
      <Para>{p.inviterName} invited you to share the team's env files on Klef.</Para>
      <Fact label="Your access" value={p.access} detail={p.accessDetail} />
      <Action href={p.inviteUrl}>Join team</Action>
      <Fallback href={p.inviteUrl} />
      <Para muted>
        The link works once, only for this address, for {p.expiresInDays} days. An admin gives you access once you
        join.
      </Para>
    </EmailLayout>
  );
}

TeamInvite.PreviewProps = {
  inviterName: "Beny Dishon",
  teamName: "Maxapp",
  access: "Developer",
  accessDetail: "Edits every environment except production",
  inviteUrl: "https://klef.sh/invite/C4_wj-9OTqYo2mGI1ULKqn9URXeNJr",
  expiresInDays: 7,
  origin: "https://klef.sh",
} satisfies TeamInviteProps;
