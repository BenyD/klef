// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The emails about an account itself: the welcome, and the alert for every
// new CLI sign-in (src/emails holds what they say).

import { createElement } from "react";
import { sendMail, type Mail } from "./mail.ts";
import { appOrigin } from "./team-mail.ts";
import Welcome, { welcomeSubject } from "../emails/welcome.tsx";
import NewDevice, { newDeviceSubject } from "../emails/new-device.tsx";

/** The first name to greet, from whatever the sign-in provider gave. */
export function firstName(name: string, email: string): string {
  return name.trim().split(/\s+/)[0] || email.split("@")[0]!;
}

/** Sends the welcome once per account; a failure never blocks sign-up. */
export async function sendWelcome(env: Env, user: { id: string; name: string; email: string }): Promise<void> {
  try {
    await sendMail(env, {
      to: user.email,
      subject: welcomeSubject(),
      email: createElement(Welcome, { origin: appOrigin(env), name: firstName(user.name, user.email) }),
      once: { key: `welcome:${user.id}`, userId: user.id },
    });
  } catch (err) {
    console.error("Welcome email failed", err);
  }
}

/** The alert for a newly approved CLI sign-in, in UTC since the server can't know the reader's time zone. */
export function newDeviceMail(env: Env, p: { email: string; deviceName: string; unlocked: boolean; at: Date }): Mail {
  const when = `${p.at.toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })} UTC`;
  const props = { origin: appOrigin(env), deviceName: p.deviceName, when, unlocked: p.unlocked, settingsUrl: `${appOrigin(env)}/app` };
  return { to: p.email, subject: newDeviceSubject(props), email: createElement(NewDevice, props) };
}
