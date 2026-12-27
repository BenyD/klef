import { listNames } from "../shared/list-names.ts";
import { Action, EmailLayout, type EmailBase, Para, Strong, Title } from "./layout.tsx";

export interface AccessGivenProps extends EmailBase {
  adminName: string;
  teamName: string;
  /** The environments they can now open, e.g. ["development", "staging"]. */
  environments: string[];
  teamUrl: string;
}

export const accessGivenSubject = (p: Pick<AccessGivenProps, "teamName">) => `You're in ${p.teamName}`;

/** Sent to a member once an admin's browser has given them their keys. */
export default function AccessGiven(p: AccessGivenProps) {
  return (
    <EmailLayout
      origin={p.origin}
      preview={`${p.adminName} gave you access. Your files are ready.`}
    >
      <Title>You're in {p.teamName}</Title>
      <Para>
        {p.adminName} gave you access to <Strong>{listNames(p.environments)}</Strong>.
      </Para>
      <Action href={p.teamUrl}>Open {p.teamName}</Action>
    </EmailLayout>
  );
}

AccessGiven.PreviewProps = {
  adminName: "Beny Dishon",
  teamName: "Acme",
  environments: ["development", "staging"],
  teamUrl: "https://klef.sh/acme",
  origin: "https://klef.sh",
} satisfies AccessGivenProps;
