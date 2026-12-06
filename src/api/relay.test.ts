import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./index.ts";
import { upstreamHeaders, upstreamUrl } from "./relay.ts";

describe("the PostHog relay", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sends events to PostHog's ingest host and static files to its assets host", () => {
    expect(upstreamUrl("https://klef.sh/api/relay/e/?compression=gzip-js&ver=1")).toBe(
      "https://eu.i.posthog.com/e/?compression=gzip-js&ver=1",
    );
    expect(upstreamUrl("https://klef.sh/api/relay/flags/?v=2")).toBe("https://eu.i.posthog.com/flags/?v=2");
    expect(upstreamUrl("https://klef.sh/api/relay/array/phc_x/config")).toBe("https://eu-assets.i.posthog.com/array/phc_x/config");
    expect(upstreamUrl("https://klef.sh/api/relay/static/recorder.js")).toBe("https://eu-assets.i.posthog.com/static/recorder.js");
  });

  it("never forwards klef.sh's cookies or the visitor's address", () => {
    const out = upstreamHeaders(
      new Headers({
        cookie: "better-auth.session_token=secret",
        "cf-connecting-ip": "203.0.113.7",
        "x-forwarded-for": "203.0.113.7",
        authorization: "Bearer klef_abc",
        "content-type": "text/plain",
        "user-agent": "test",
      }),
    );
    expect([...out.keys()].sort()).toEqual(["content-type", "user-agent"]);
  });

  it("relays from klef.sh and strips any cookie PostHog sets", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("{}", { status: 200, headers: { "set-cookie": "ph=1", "content-type": "application/json" } }),
    );
    const res = await worker.request(
      "https://klef.sh/api/relay/e/?ver=1",
      { method: "POST", body: "data", headers: { cookie: "better-auth.session_token=secret", "content-type": "text/plain" } },
      env,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeNull();
    const [url, init] = spy.mock.calls[0]!;
    expect(url).toBe("https://eu.i.posthog.com/e/?ver=1");
    expect(new Headers(init?.headers).get("cookie")).toBeNull();
  });

  it("is a 404 anywhere but klef.sh, and on a self-hosted server", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    expect((await worker.request("http://localhost:5173/api/relay/e/", { method: "POST" }, env)).status).toBe(404);
    expect((await worker.request("https://klef.sh/api/relay/e/", { method: "POST" }, { ...env, KLEF_SELF_HOSTED: "true" })).status).toBe(404);
    expect(spy).not.toHaveBeenCalled();
  });
});
