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
      expect(html).toContain("https://klef.sh/email/logo.png");
      expect(html).toContain("https://klef.sh/email/wordmark.png");
      expect(text).toMatch(/© \d{4} Klef\. All rights reserved\./);
      // No em dashes in anything a person reads.
      expect(text).not.toContain("—");
    });
  }

  it("puts the invite link in the invite, as a button and as text", async () => {
    const html = await render(<TeamInvite {...TeamInvite.PreviewProps} />);
    expect(html.split(TeamInvite.PreviewProps.inviteUrl).length - 1).toBeGreaterThanOrEqual(2);
  });
});
