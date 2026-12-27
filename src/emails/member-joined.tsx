import { Action, EmailLayout, type EmailBase, Note, Para, Title } from "./layout.tsx";

export interface MemberJoinedProps extends EmailBase {
  memberName: string;
  memberEmail: string;
  teamName: string;
  teamUrl: string;
}

export const memberJoinedSubject = (p: Pick<MemberJoinedProps, "memberName" | "teamName">) =>
  `${p.memberName} joined ${p.teamName} and needs access`;

/**
 * Sent to a team's owner and admins when someone accepts an invite. Keys can
 * only be handed out from an admin's browser, so without this the new member
 * waits until an admin happens to open the team.
 */
export default function MemberJoined(p: MemberJoinedProps) {
  return (
    <EmailLayout
      origin={p.origin}
      preview="They can't open any files until you give them access."
    >
      <Title>{p.memberName} needs access</Title>
      <Para>They joined {p.teamName}, but can't open any files until you give them access.</Para>
      <Action href={p.teamUrl}>Give access</Action>
      <Note>They joined as {p.memberEmail}. You'll check a short code with them first.</Note>
    </EmailLayout>
  );
}

MemberJoined.PreviewProps = {
  memberName: "Ada Lovelace",
  memberEmail: "ada@acme.dev",
  teamName: "Acme",
  teamUrl: "https://klef.sh/acme",
  origin: "https://klef.sh",
} satisfies MemberJoinedProps;
