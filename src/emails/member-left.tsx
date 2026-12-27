import { Action, Details, EmailLayout, type EmailBase, Note, Para, Title } from "./layout.tsx";

export interface MemberLeftProps extends EmailBase {
  memberName: string;
  teamName: string;
  /** "removed" by an admin, or "left" on their own (including deleting their account). */
  how: "removed" | "left";
  /** Names only: what they could read, e.g. "development, staging". */
  couldRead: string;
  /** False when they left before anyone gave them a key. */
  hadKeys: boolean;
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
      preview={
        p.hadKeys
          ? "Change the important API keys and passwords they could read."
          : "They never had access to any files, so there's nothing to do."
      }
      footer={`Sent to admins of ${p.teamName}.`}
    >
      <Title>
        {p.memberName} {p.how === "removed" ? "was removed from" : "left"} {p.teamName}
      </Title>
      {!p.hadKeys ? (
        <Para>They never had access to any files, so there's nothing to do.</Para>
      ) : p.rotated ? (
        <Para>They can't read anything you save from now on.</Para>
      ) : (
        <Para>They can't open this workspace any more. Open it once and Klef rotates the keys they had.</Para>
      )}
      {p.hadKeys && (
        <Details
          rows={[
            { label: "Could read", value: p.couldRead },
            { label: "Keys", value: p.rotated ? "Rotated" : "Not rotated yet" },
          ]}
        />
      )}
      <Action href={p.teamUrl}>{p.hadKeys && !p.rotated ? "Rotate keys" : `Open ${p.teamName}`}</Action>
      {p.hadKeys && (
        <Note>
          They may have kept copies, so change any important API keys and passwords they could read.
        </Note>
      )}
    </EmailLayout>
  );
}

MemberLeft.PreviewProps = {
  memberName: "Ada Lovelace",
  teamName: "Acme",
  how: "left",
  couldRead: "development, staging",
  hadKeys: true,
  rotated: false,
  teamUrl: "https://klef.sh/acme",
  origin: "https://klef.sh",
} satisfies MemberLeftProps;
