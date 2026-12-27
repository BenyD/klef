import { Action, Command, Details, EmailLayout, type EmailBase, Note, Para, Title } from "./layout.tsx";

export interface AccessGivenProps extends EmailBase {
  adminName: string;
  teamName: string;
  /** The environments they can now open, e.g. ["development", "staging"]. */
  environments: string[];
  teamUrl: string;
}

export const accessGivenSubject = (p: Pick<AccessGivenProps, "teamName">) => `You have access to ${p.teamName}`;

/** Sent to a member once an admin's browser has given them their keys. */
export default function AccessGiven(p: AccessGivenProps) {
  return (
    <EmailLayout
      origin={p.origin}
      context={p.teamName}
      preview={`${p.adminName} gave you the keys. Pull, run and sync from any device.`}
      footer={`You get this because you are a member of ${p.teamName}.`}
    >
      <Title>You can open {p.teamName}</Title>
      <Para>{p.adminName} gave you access. Use the values in the browser, the CLI and your coding agent.</Para>
      <Details rows={[{ label: p.environments.length === 1 ? "Environment" : "Environments", value: p.environments.join(", ") }]} />
      <Action href={p.teamUrl}>Open {p.teamName}</Action>
      <Note>In a linked repo, run your app with the values in place.</Note>
      <Command>npx @klefsh/cli run -- npm run dev</Command>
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
