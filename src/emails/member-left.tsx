import { Action, Callout, Details, EmailLayout, type EmailBase, Note, Para, Title } from "./layout.tsx";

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
      context={p.teamName}
      preview={
        p.hadKeys
          ? `They could read ${p.couldRead}. Change the important values at their providers.`
          : "They never had keys, so there is nothing to change."
      }
      footer={`You get this because you are an admin of ${p.teamName}.`}
    >
      <Title>
        {p.memberName} {p.how === "removed" ? "was removed from" : "left"} {p.teamName}
      </Title>
      {!p.hadKeys ? (
        <Para>They never had keys here, so they could not read any value and there is nothing to change.</Para>
      ) : p.rotated ? (
        <Para>Their keys are rotated, so they can't read anything saved from now on.</Para>
      ) : (
        <>
          <Para>They can't open this workspace any more. One step is left for you.</Para>
          <Callout title="Their keys are not rotated yet">
            Rotation needs an admin's browser, and runs when you open the workspace.
          </Callout>
        </>
      )}
      {p.hadKeys && <Details rows={[{ label: "Could read", value: p.couldRead, note: "Names only. Klef never sees values." }]} />}
      <Action href={p.teamUrl}>{p.hadKeys && !p.rotated ? "Open and rotate" : `Open ${p.teamName}`}</Action>
      {p.hadKeys && (
        <Note>
          Rotation can't take back what they already saw. Change the important values, like API keys and database
          passwords, at their providers.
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
