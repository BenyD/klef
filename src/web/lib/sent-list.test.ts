import { describe, expect, it } from "vitest";
import type { SendSummary } from "../../shared/api-types.ts";
import { expiryTime, opensLabel, sentDetail, splitSent, untilTime } from "./sent-list.ts";

const now = new Date("2026-11-02T12:00:00Z");
const send = (over: Partial<SendSummary>): SendSummary => ({
  id: "s",
  createdAt: "2026-11-02T10:00:00Z",
  expiresAt: "2026-11-03T10:00:00Z",
  views: 1,
  viewsLeft: 1,
  openedAt: null,
  passphrase: false,
  state: "waiting",
  ...over,
});

describe("sent list", () => {
  it("says the future the short way", () => {
    expect(untilTime(new Date("2026-11-03T10:00:00Z"), now)).toBe("in 22 hours");
    expect(untilTime(new Date("2026-11-09T12:00:00Z"), now)).toBe("in 7 days");
    expect(untilTime(new Date("2026-11-02T12:20:00Z"), now)).toBe("in 20 minutes");
  });

  it("describes each state in one line", () => {
    expect(sentDetail(send({}), now)).toBe("Sent 2 hours ago, expires in 22 hours");
    expect(sentDetail(send({ views: 3, viewsLeft: 2 }), now)).toBe("Sent 2 hours ago, expires in 22 hours, 2 of 3 opens left");
    expect(sentDetail(send({ state: "opened", openedAt: "2026-11-02T11:00:00Z" }), now)).toBe("Opened 1 hour ago");
    expect(sentDetail(send({ state: "expired", expiresAt: "2026-11-01T12:00:00Z" }), now)).toBe("Expired 1 day ago, never opened");
    expect(sentDetail(send({ state: "revoked" }), now)).toBe("Revoked, sent 2 hours ago");
    expect(sentDetail(send({ state: "expired", expiresAt: "2026-11-01T12:00:00Z", openedAt: "2026-11-01T09:00:00Z", views: 3, viewsLeft: 2 }), now)).toBe(
      "Expired 1 day ago, last opened 1 day ago",
    );
  });

  it("puts waiting links first", () => {
    const { waiting, earlier } = splitSent([send({ id: "a", state: "opened" }), send({ id: "b" })]);
    expect(waiting.map((s) => s.id)).toEqual(["b"]);
    expect(earlier.map((s) => s.id)).toEqual(["a"]);
  });

  it("says exactly when a link stops working", () => {
    // Local times, so the test holds in any time zone.
    const at = new Date(2026, 10, 7, 9, 0);
    expect(expiryTime(new Date(2026, 10, 7, 14, 32), at, "en-GB")).toBe("today at 14:32");
    expect(expiryTime(new Date(2026, 10, 8, 9, 5), at, "en-GB")).toBe("tomorrow at 9:05");
    expect(expiryTime(new Date(2026, 10, 14, 18, 0), at, "en-GB")).toBe("Sat 14 Nov at 18:00");
    expect(expiryTime(new Date(2027, 0, 2, 8, 0), at, "en-GB")).toBe("Sat 2 Jan 2027 at 8:00");
  });

  it("names how often a link opens", () => {
    expect(opensLabel(1)).toBe("Opens once");
    expect(opensLabel(3)).toBe("Opens 3 times");
  });
});
