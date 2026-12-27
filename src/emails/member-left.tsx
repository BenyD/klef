import { Action, EmailLayout, type EmailBase, Para, Part, Steps, Strong, Title } from "./layout.tsx";

export interface MemberLeftProps extends EmailBase {
  memberName: string;
  teamName: string;
  /** "removed" by an admin, or "left" on their own (including deleting their account). */
  how: "removed" | "left";
  /** Names only: what they could read, e.g. "development and staging". */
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
      footer={`You got this because you manage ${p.teamName} on Klef.`}
    >
      <Title>
        {p.memberName} {p.how === "removed" ? "was removed from" : "left"} {p.teamName}
      </Title>
      {p.hadKeys ? (
        <Para>
          They can't open {p.teamName} on Klef anymore. Before that, they could read <Strong>{p.couldRead}</Strong>.
        </Para>
      ) : (
        <Para>They never had access to any files, so there's nothing to do.</Para>
      )}
      <Action href={p.teamUrl}>Open {p.teamName}</Action>
      {p.hadKeys && (
        <Part title="What to do now">
          <Steps
            steps={[
              ...(p.rotated ? [] : [{ text: `Open ${p.teamName}, and Klef replaces the encryption keys they had.` }]),
              { text: "Change the important API keys and passwords they could read. They may have kept copies." },
            ]}
          />
        </Part>
      )}
    </EmailLayout>
  );
}

MemberLeft.PreviewProps = {
  memberName: "Ada Lovelace",
  teamName: "Acme",
  how: "left",
  couldRead: "development and staging",
  hadKeys: true,
  rotated: false,
  teamUrl: "https://klef.sh/acme",
  origin: "https://klef.sh",
} satisfies MemberLeftProps;
