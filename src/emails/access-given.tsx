import { Action, Code, EmailLayout, type EmailBase, Fact, Para, Title } from "./layout.tsx";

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
      preview={`${p.adminName} gave you the keys. Pull, run and sync from any device.`}
      footer={`You get this because you are a member of ${p.teamName}.`}
    >
      <Title>You can open {p.teamName}</Title>
      <Para>{p.adminName} gave you access. The values are yours to use in the browser, the CLI and your agent.</Para>
      <Fact label="Environments" value={p.environments.join(", ")} />
      <Para muted>In a repo the team has linked</Para>
      <Code>klef run -- npm run dev</Code>
      <Action href={p.teamUrl}>Open {p.teamName}</Action>
    </EmailLayout>
  );
}

AccessGiven.PreviewProps = {
  adminName: "Beny Dishon",
  teamName: "Maxapp",
  environments: ["development", "staging"],
  teamUrl: "https://klef.sh/maxapp",
  origin: "https://klef.sh",
} satisfies AccessGivenProps;
