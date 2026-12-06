import { Action, EmailLayout, type EmailBase, Fact, Para, Title } from "./layout.tsx";

export interface MemberJoinedProps extends EmailBase {
  memberName: string;
  memberEmail: string;
  teamName: string;
  access: string;
  teamUrl: string;
}

export const memberJoinedSubject = (p: Pick<MemberJoinedProps, "memberName" | "teamName">) =>
  `${p.memberName} joined ${p.teamName}. Give them access`;

/**
 * Sent to a team's owner and admins when someone accepts an invite. Keys can
 * only be handed out from an admin's browser, so without this the new member
 * waits until an admin happens to open the team.
 */
export default function MemberJoined(p: MemberJoinedProps) {
  return (
    <EmailLayout
      origin={p.origin}
      preview={`${p.memberName} can't open anything until you give them access. It takes one click.`}
      footer={`You get this because you are an admin of ${p.teamName}.`}
    >
      <Title>{p.memberName} joined {p.teamName}</Title>
      <Para>They accepted your invite, but can't open any values until you give them access. It takes one click.</Para>
      <Fact label="Joined as" value={p.access} detail={p.memberEmail} />
      <Action href={p.teamUrl}>Give access</Action>
      <Para muted>
        This needs you because Klef can't hand out keys itself. Only a team admin's browser can, so Klef never holds
        them.
      </Para>
    </EmailLayout>
  );
}

MemberJoined.PreviewProps = {
  memberName: "Ada Lovelace",
  memberEmail: "ada@maxapp.dev",
  teamName: "Maxapp",
  access: "Developer",
  teamUrl: "https://klef.sh/maxapp",
  origin: "https://klef.sh",
} satisfies MemberJoinedProps;
