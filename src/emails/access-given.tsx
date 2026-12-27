import { Action, EmailLayout, type EmailBase, Command, Names, Note, Para, Part, Title } from "./layout.tsx";

export interface AccessGivenProps extends EmailBase {
  adminName: string;
  teamName: string;
  /** The environments they can now open, e.g. ["development", "staging"]. */
  environments: string[];
  teamUrl: string;
}

export const accessGivenSubject = (p: Pick<AccessGivenProps, "teamName">) => `You now have access to ${p.teamName}`;

/** Sent to a member once an admin's browser has given them their keys. */
export default function AccessGiven(p: AccessGivenProps) {
  return (
    <EmailLayout
      origin={p.origin}
      preview={`${p.adminName} gave you access. Your files are ready.`}
      footer={`You got this because you're a member of ${p.teamName} on Klef.`}
    >
      <Title>You now have access to {p.teamName}</Title>
      <Para>{p.adminName} gave you access to the env files for:</Para>
      <Names names={p.environments} />
      <Action href={p.teamUrl}>Open {p.teamName}</Action>
      <Part title="Use them in your project">
        <Note>In a repo that's linked to Klef, this starts your app with its variables loaded.</Note>
        <Command>npx @klefsh/cli run -- npm run dev</Command>
      </Part>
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
