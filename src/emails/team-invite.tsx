import { Action, EmailLayout, type EmailBase, Note, Para, Part, Steps, Title } from "./layout.tsx";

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
      footer={`You got this because ${p.inviterName} invited this address to ${p.teamName}.`}
    >
      <Title>Join {p.teamName} on Klef</Title>
      <Para>
        {p.inviterName} invited you to {p.teamName}. It's where the team keeps its env files, so you can get the ones
        you need without anyone pasting them in chat.
      </Para>
      <Action href={p.inviteUrl}>Accept invite</Action>
      <Part title="What happens next">
        <Steps
          steps={[
            { text: "Accept the invite and sign in with this email address." },
            { text: `An admin of ${p.teamName} gives you access to the files.` },
            { text: "We email you as soon as you can open them." },
          ]}
        />
      </Part>
      <Part title={`This invite expires in ${p.expiresInDays} ${p.expiresInDays === 1 ? "day" : "days"}`}>
        <Note>If you weren't expecting it, you can ignore this email.</Note>
      </Part>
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
