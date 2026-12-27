import { Action, Details, EmailLayout, type EmailBase, Note, Para, Title } from "./layout.tsx";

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
      context="Security"
      preview="If this wasn't you, revoke it now."
      footer="Sent every time a new device signs in."
    >
      <Title>A new device signed in</Title>
      <Para>If this was you, you're all set. If not, revoke it now.</Para>
      <Details
        rows={[
          { label: "Device", value: p.deviceName, mono: true },
          { label: "Approved", value: p.when },
          {
            label: "It can",
            value: p.unlocked ? "Read and change your env files" : "See file names only",
          },
        ]}
      />
      <Action href={p.settingsUrl}>Review devices</Action>
      {p.unlocked && <Note>If it wasn't you, change your important API keys and passwords too.</Note>}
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
