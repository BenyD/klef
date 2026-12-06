import { Action, EmailLayout, type EmailBase, Fact, Para, Title } from "./layout.tsx";

export interface MemberLeftProps extends EmailBase {
  memberName: string;
  teamName: string;
  /** "removed" by an admin, or "left" on their own (including deleting their account). */
  how: "removed" | "left";
  /** Names only: what they could read, e.g. "12 values in 2 development files". */
  couldRead: string;
  /** Whether the keys they held are already rotated, or wait for an admin's browser. */
  rotated: boolean;
  teamUrl: string;
}

export const memberLeftSubject = (p: Pick<MemberLeftProps, "memberName" | "teamName" | "how">) =>
  `${p.memberName} ${p.how === "removed" ? "was removed from" : "left"} ${p.teamName}`;

/**
 * Sent to a team's owner and admins when someone leaves or is removed. It
 * says which values to change at their providers: rotation protects what is
 * saved next, not what the person already saw.
 */
export default function MemberLeft(p: MemberLeftProps) {
  return (
    <EmailLayout
      origin={p.origin}
      preview={`They could read ${p.couldRead}. Change the important ones at their providers.`}
      footer={`You get this because you are an admin of ${p.teamName}.`}
    >
      <Title>
        {p.memberName} {p.how === "removed" ? "no longer has access" : "left"} {p.teamName}
      </Title>
      <Para>
        {p.rotated
          ? "Their keys are rotated, so nothing saved from now on is readable to them."
          : "Their keys rotate the next time an admin opens the team. Open it now to close that gap."}
      </Para>
      <Fact label="They could read" value={p.couldRead} detail="Names only. Klef never sees values." />
      <Para>
        Rotation can't take back what they already saw. Change the important values (API keys, database passwords) at
        their providers.
      </Para>
      <Action href={p.teamUrl}>{p.rotated ? "Open the team" : "Rotate now"}</Action>
    </EmailLayout>
  );
}

MemberLeft.PreviewProps = {
  memberName: "Ada Lovelace",
  teamName: "Maxapp",
  how: "left",
  couldRead: "12 values in 2 development files",
  rotated: false,
  teamUrl: "https://klef.sh/maxapp",
  origin: "https://klef.sh",
} satisfies MemberLeftProps;
