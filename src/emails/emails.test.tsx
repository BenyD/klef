import { describe, expect, it } from "vitest";
import { render, toPlainText } from "react-email";
import { createElement, type ComponentType } from "react";
import AccessGiven from "./access-given.tsx";
import MemberJoined from "./member-joined.tsx";
import MemberLeft from "./member-left.tsx";
import NewDevice from "./new-device.tsx";
import TeamInvite from "./team-invite.tsx";
import Welcome from "./welcome.tsx";

// Every template renders from its preview props into HTML a mail client can
// show, with the copy rules the rest of Klef follows.

type Template = ComponentType<Record<string, unknown>> & { PreviewProps: Record<string, unknown> };
const templates: Record<string, Template> = {
  AccessGiven,
  MemberJoined,
  MemberLeft,
  NewDevice,
  TeamInvite,
  Welcome,
} as unknown as Record<string, Template>;

describe("email templates", () => {
  for (const [name, Email] of Object.entries(templates)) {
    it(`${name} renders with the shared frame`, async () => {
      const html = await render(createElement(Email, Email.PreviewProps));
      const text = toPlainText(html);
      expect(html).toMatch(/^<!DOCTYPE html/);
      // Images come from klef.sh, never from the preview server.
      expect(html).toContain("https://klef.sh/email/band.png");
      // Readable on a dark inbox: the classes carry the dark palette.
      expect(html).toContain("prefers-color-scheme: dark");
      // One primary per email, as in the app.
      expect(html.match(/background-color:#F88A3D/gi)).toHaveLength(1);
      expect(text).toMatch(/© \d{4} Klef\. All rights reserved\./);
      // No em dashes in anything a person reads.
      expect(text).not.toContain("—");
    });
  }

  it("says when a leaver's keys still need rotating, and when there is nothing to do", async () => {
    const say = async (p: object) => toPlainText(await render(<MemberLeft {...MemberLeft.PreviewProps} {...p} />));
    expect(await say({ rotated: false })).toContain("replaces the encryption keys");
    expect(await say({ rotated: true })).not.toContain("replaces the encryption keys");
    const none = await say({ hadKeys: false, couldRead: "Nothing", rotated: false });
    expect(none).toContain("nothing to do");
    expect(none).not.toContain("replaces the encryption keys");
  });

  it("keeps the invite link readable in the plain-text version", async () => {
    const text = toPlainText(await render(<TeamInvite {...TeamInvite.PreviewProps} />));
    expect(text).toContain(TeamInvite.PreviewProps.inviteUrl);
  });
});
