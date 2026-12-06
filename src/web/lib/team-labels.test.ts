import { describe, expect, it } from "vitest";
import { accessDetail, accessLabel, choiceToAccess, inviteExpiry, inviteUrl, parseEmails, waitingFor } from "./team-labels.ts";
import type { TeamMember } from "../../shared/api-types.ts";

const member = (over: Partial<TeamMember>): TeamMember => ({
  userId: "u",
  name: "U",
  email: "u@x.dev",
  role: "member",
  preset: "developer",
  fingerprint: "ab",
  ...over,
});

describe("team labels", () => {
  it("names access the way people pick it", () => {
    expect(accessLabel("owner", "admin")).toBe("Owner");
    expect(accessLabel("admin", "admin")).toBe("Admin");
    expect(accessLabel("member", "read")).toBe("Read only");
    expect(accessLabel("member", "custom")).toBe("Custom");
    expect(choiceToAccess("admin")).toEqual({ role: "admin", preset: "admin" });
    expect(choiceToAccess("read")).toEqual({ role: "member", preset: "read" });
  });

  it("parses pasted email lists and builds invite links", () => {
    expect(parseEmails("A@x.dev, b@x.dev\nb@x.dev  c@x.dev;")).toEqual(["a@x.dev", "b@x.dev", "c@x.dev"]);
    expect(parseEmails("  ")).toEqual([]);
    expect(inviteUrl("https://klef.sh/", "tok")).toBe("https://klef.sh/invite/tok");
  });

  it("says who is still waiting for keys, and why", () => {
    expect(waitingFor(member({ role: "owner" }))).toBeNull();
    expect(waitingFor(member({ fingerprint: null }))).toBe("sharing-key");
    expect(waitingFor(member({ grants: [{ projectId: "p", environment: "", access: "write", ready: false }] }))).toBe("access");
    expect(waitingFor(member({ role: "admin", preset: "admin", ready: false }))).toBe("access");
    expect(waitingFor(member({ grants: [{ projectId: "p", environment: "", access: "write", ready: true }] }))).toBeNull();
  });
});

describe("inviteExpiry", () => {
  const now = Date.parse("2026-11-02T12:00:00Z");
  it("counts whole days left, the short way", () => {
    expect(inviteExpiry("2026-11-09T12:00:00Z", now)).toBe("expires in 7 days");
    expect(inviteExpiry("2026-11-03T09:00:00Z", now)).toBe("expires tomorrow");
    expect(inviteExpiry("2026-11-02T11:00:00Z", now)).toBe("expired");
  });
});

describe("accessDetail", () => {
  it("says in one line what each role can do", () => {
    expect(accessDetail("owner", "admin")).toBe("Pays for the team, and can do everything");
    expect(accessDetail("admin", "admin")).toBe("Everything, including production and people");
    expect(accessDetail("member", "developer")).toBe("Edits every environment except production");
    expect(accessDetail("member", "read")).toBe("Reads every environment except production");
    expect(accessDetail("member", "custom")).toBe("Only the environments an admin chose");
  });
});
