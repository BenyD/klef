import { Action, Details, EmailLayout, type EmailBase, Note, Para, Title } from "./layout.tsx";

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
      context={p.teamName}
      preview={`${p.memberName} can't open anything until you give them access. It takes one click.`}
      footer={`You get this because you are an admin of ${p.teamName}.`}
    >
      <Title>{p.memberName} is waiting for access</Title>
      <Para>They joined {p.teamName}, but can't open any values until you give them access. It takes one click.</Para>
      <Details
        rows={[
          { label: "Member", value: p.memberName, note: p.memberEmail },
          { label: "Access", value: p.access },
        ]}
      />
      <Action href={p.teamUrl}>Give access</Action>
      <Note>Only an admin's browser can hand out keys. Klef never holds them, so it can't do this for you.</Note>
    </EmailLayout>
  );
}

MemberJoined.PreviewProps = {
  memberName: "Ada Lovelace",
  memberEmail: "ada@acme.dev",
  teamName: "Acme",
  access: "Developer",
  teamUrl: "https://klef.sh/acme",
  origin: "https://klef.sh",
} satisfies MemberJoinedProps;
