import { Action, EmailLayout, type EmailBase, Para, Part, Steps, Strong, Title } from "./layout.tsx";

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
      footer="You get this every time a new device signs in to your account."
    >
      <Title>A new device signed in to your account</Title>
      <Para>
        <Strong>{p.deviceName}</Strong> signed in on {p.when}. It can{" "}
        {p.unlocked ? "read and change your env files" : "see your file names, but not what's in them"}.
      </Para>
      <Para>If this was you, there's nothing to do.</Para>
      <Action href={p.settingsUrl}>Review devices</Action>
      <Part title="If this wasn't you">
        <Steps
          steps={[
            { text: "Revoke the device now, so it can't use your account." },
            ...(p.unlocked ? [{ text: "Change the important API keys and passwords in your files." }] : []),
          ]}
        />
      </Part>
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
