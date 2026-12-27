import { Action, Command, Details, EmailLayout, type EmailBase, Note, Para, Title } from "./layout.tsx";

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
      context={p.teamName}
      preview={`${p.adminName} gave you access. Your files are ready.`}
      footer={`Sent to you as a member of ${p.teamName}.`}
    >
      <Title>You now have access to {p.teamName}</Title>
      <Para>{p.adminName} gave you access. Your files are ready to open.</Para>
      <Details rows={[{ label: p.environments.length === 1 ? "Environment" : "Environments", value: p.environments.join(", ") }]} />
      <Action href={p.teamUrl}>Open {p.teamName}</Action>
      <Note>Or run your app with its variables, from a linked repo.</Note>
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
