import { Action, EmailLayout, type EmailBase, Note, Para, Strong, Title } from "./layout.tsx";

export interface NewDeviceProps extends EmailBase {
  /** What the token is called, e.g. "macOS on work-laptop". */
  deviceName: string;
  /** When it was approved, already formatted for the reader. */
  when: string;
  /** Whether the approval also unlocked the CLI with the vault key. */
  unlocked: boolean;
  settingsUrl: string;
}

export const newDeviceSubject = (p: Pick<NewDeviceProps, "deviceName">) => `New sign-in to Klef from ${p.deviceName}`;

/** Sent when a CLI sign-in is approved, so a login nobody expected is seen. */
export default function NewDevice(p: NewDeviceProps) {
  return (
    <EmailLayout
      origin={p.origin}
      preview="If this wasn't you, revoke it now."
    >
      <Title>New sign-in to Klef</Title>
      <Para>
        <Strong>{p.deviceName}</Strong> signed in on {p.when}. It can {p.unlocked ? "read and change your env files" : "only see file names"}.
      </Para>
      <Action href={p.settingsUrl}>Review devices</Action>
      <Note>
        Not you? Revoke it now{p.unlocked && ", then change your important API keys and passwords"}.
      </Note>
    </EmailLayout>
  );
}

NewDevice.PreviewProps = {
  deviceName: "macOS on work-laptop",
  when: "2 November 2026, 11:04 PM IST",
  unlocked: true,
  settingsUrl: "https://klef.sh/app?settings=tokens",
  origin: "https://klef.sh",
} satisfies NewDeviceProps;
