import { Action, EmailLayout, type EmailBase, Fact, Para, Title } from "./layout.tsx";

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
      preview={`${p.deviceName} can now ${p.unlocked ? "pull and push" : "reach"} your vault.`}
      footer="You get this for every new sign-in, because it can reach your secrets."
    >
      <Title>A new device signed in</Title>
      <Para>
        The Klef CLI on this device was approved from your browser.
        {p.unlocked ? " It was also unlocked, so it can pull and push without your passphrase." : ""}
      </Para>
      <Fact label="Device" value={p.deviceName} detail={p.when} />
      <Para>If this was you, there is nothing to do. If not, revoke it now and change your passphrase.</Para>
      <Action href={p.settingsUrl}>Review devices</Action>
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
