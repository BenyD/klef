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
      preview={`${p.deviceName} can now ${p.unlocked ? "pull and push" : "reach"} your vault.`}
      footer="You get this for every new sign-in, because it can reach your secrets."
    >
      <Title>A new device signed in</Title>
      <Para>The Klef CLI on this device was approved from your browser.</Para>
      <Details
        rows={[
          { label: "Device", value: p.deviceName, mono: true },
          { label: "Approved", value: p.when },
          {
            label: "It can",
            value: p.unlocked ? "Pull and push" : "See names only",
            note: p.unlocked ? "Unlocked, so it reads values without asking you again" : "Reading a value still needs you to unlock it there",
          },
        ]}
      />
      <Action href={p.settingsUrl}>Review devices</Action>
      <Note>
        If this was you, there is nothing to do. If not, revoke it now
        {p.unlocked ? ", then change your important values at their providers." : "."}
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
