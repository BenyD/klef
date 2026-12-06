import { describe, expect, it } from "vitest";
import type { CaptureResult } from "posthog-js/dist/module.full.no-external";
import { isPublicPath, scrubEvent, scrubText, scrubUrl } from "./telemetry.ts";

const event = (name: string, url: string, extra: Record<string, unknown> = {}) =>
  ({ event: name, uuid: "u", properties: { $current_url: url, ...extra } }) as unknown as CaptureResult;

describe("what PostHog may see", () => {
  it("knows the public pages, with or without a trailing slash", () => {
    expect(isPublicPath("/")).toBe(true);
    expect(isPublicPath("/compare/")).toBe(true);
    expect(isPublicPath("/benys-team")).toBe(false);
    expect(isPublicPath("/s/abc")).toBe(false);
  });

  it("counts the docs as public, but not a lookalike path", () => {
    expect(isPublicPath("/docs")).toBe(true);
    expect(isPublicPath("/docs/guides/self-hosting/")).toBe(true);
    expect(isPublicPath("/docsx")).toBe(false);
    expect(scrubUrl("https://klef.sh/docs/cli?q=x#flags")).toBe("https://klef.sh/docs/cli");
  });

  it("keeps public URLs and their utm tags, and nothing else", () => {
    expect(scrubUrl("https://klef.sh/compare?utm_source=hn&ref=x#top")).toBe("https://klef.sh/compare?utm_source=hn");
  });

  it("reduces every app URL to /:app, so no workspace or file name goes out", () => {
    expect(scrubUrl("https://klef.sh/benys-team/klef/.env.local")).toBe("https://klef.sh/:app");
    expect(scrubUrl("https://klef.sh/invite/C4_wj-9OTqYo2mGI1ULKqn9U")).toBe("https://klef.sh/:app");
    expect(scrubUrl("https://klef.sh/cli?code=ABCD-1234")).toBe("https://klef.sh/:app");
  });

  it("drops anything sent from a send link, whose URL holds a decryption key", () => {
    expect(scrubEvent(event("$pageview", "https://klef.sh/s/abc#key-material"))).toBeNull();
    expect(scrubEvent(event("$exception", "https://klef.sh/s/abc#key-material"))).toBeNull();
  });

  it("drops clicks, heatmaps and replay outside public pages, and keeps them on them", () => {
    for (const name of ["$autocapture", "$$heatmap", "$snapshot", "$rageclick", "$web_vitals"]) {
      expect(scrubEvent(event(name, "https://klef.sh/benys-team"))).toBeNull();
      expect(scrubEvent(event(name, "https://klef.sh/compare"))).not.toBeNull();
    }
  });

  it("keeps app page views and errors, with the URL and message scrubbed", () => {
    const view = scrubEvent(event("$pageview", "https://klef.sh/benys-team/klef", { $pathname: "/benys-team/klef", $referrer: "https://klef.sh/invite/tok?x=1" }))!;
    expect(view.properties).toMatchObject({ $current_url: "https://klef.sh/:app", $pathname: "/:app", $referrer: "https://klef.sh/:app" });

    const err = scrubEvent(
      event("$exception", "https://klef.sh/benys-team", {
        // A made-up key, assembled so secret scanners don't flag the fixture.
        $exception_list: [{ type: "Error", value: `bad key ${"sk_" + "live_"}51Habcdefghijklmnopqrstuvwxyz` }],
      }),
    )!;
    expect(err.properties.$exception_list[0].value).toBe("bad key [redacted]");
  });

  it("scrubs key-shaped runs from text and leaves words alone", () => {
    expect(scrubText("Unexpected token in JSON at position 12")).toBe("Unexpected token in JSON at position 12");
    expect(scrubText("the token ghp_0123456789abcdefABCDEF0123 failed")).toBe("the token [redacted] failed");
  });
});
