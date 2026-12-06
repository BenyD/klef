import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { milestoneEvent, serverErrorEvent, shouldReport, shouldTrack } from "./telemetry.ts";

describe("product milestones", () => {
  it("are counted on klef.sh only", () => {
    expect(shouldTrack({ ...env, BETTER_AUTH_URL: "https://klef.sh" })).toBe(true);
    expect(shouldTrack(env)).toBe(false);
    expect(shouldTrack({ ...env, BETTER_AUTH_URL: "http://localhost:5173" })).toBe(false);
    expect(shouldTrack({ ...env, BETTER_AUTH_URL: "https://klef.sh", KLEF_SELF_HOSTED: "true" })).toBe(false);
  });

  it("carry no account: a fresh id each time and no person profile", () => {
    const a = milestoneEvent({ event: "file_saved", client: "cli", first_version: true, team: false });
    const b = milestoneEvent({ event: "file_saved", client: "cli", first_version: true, team: false });
    expect(a.distinct_id).not.toBe(b.distinct_id);
    expect(a.event).toBe("file_saved");
    expect(a.properties).toEqual({
      client: "cli",
      first_version: true,
      team: false,
      source: "server",
      $process_person_profile: false,
    });
  });
});

describe("server error reporting", () => {
  it("reports from klef.sh only, and never from a self-hosted server", () => {
    expect(shouldReport(env, "https://klef.sh/api/vault")).toBe(true);
    expect(shouldReport(env, "http://localhost:5173/api/vault")).toBe(false);
    expect(shouldReport(env, "https://klef.example.com/api/vault")).toBe(false);
    expect(shouldReport({ ...env, KLEF_SELF_HOSTED: "true" }, "https://klef.sh/api/vault")).toBe(false);
  });

  it("sends the route pattern and a scrubbed message, nothing else from the request", () => {
    const e = serverErrorEvent(new Error("D1 failed for token abcdefghijklmnopqrstuvwxyz0123"), "/api/vault/:id", "PUT");
    expect(e.properties).toMatchObject({ route: "/api/vault/:id", method: "PUT", $process_person_profile: false });
    expect(e.properties.$exception_list[0]!.value).toBe("D1 failed for token [redacted]");
    expect(JSON.stringify(e)).not.toContain("abcdefghijklmnopqrstuvwxyz0123");
  });
});
