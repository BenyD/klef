import { Action, EmailLayout, type EmailBase, Para, Part, Steps, Strong, Title } from "./layout.tsx";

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
      footer={`You got this because you manage ${p.teamName} on Klef.`}
    >
      <Title>{p.memberName} is waiting for access</Title>
      <Para>
        They joined {p.teamName} as <Strong>{p.memberEmail}</Strong>, but can't open any files until you give them
        access.
      </Para>
      <Action href={p.teamUrl}>Give access</Action>
      <Part title="What happens next">
        <Steps
          steps={[
            { text: "Check a short code with them first, so you know it's really them." },
            { text: "Give them access. We email them when their files are ready." },
          ]}
        />
      </Part>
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
