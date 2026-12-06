import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sitemapXml } from "../src/web/lib/seo.ts";
import { INDEXNOW_KEY, KEY_LOCATION, indexNowPayload, sitemapUrls } from "./indexnow.ts";

describe("sitemapUrls", () => {
  it("reads every <loc> from the marketing sitemap", () => {
    expect(sitemapUrls(sitemapXml(["/", "/compare"]))).toEqual([
      "https://klef.sh/",
      "https://klef.sh/compare",
    ]);
  });

  it("tolerates whitespace inside <loc>", () => {
    expect(sitemapUrls("<url><loc>\n  https://klef.sh/docs/  \n</loc></url>")).toEqual([
      "https://klef.sh/docs/",
    ]);
  });
});

describe("indexNowPayload", () => {
  it("keeps our own host only, each URL once", () => {
    const body = indexNowPayload([
      "https://klef.sh/",
      "https://klef.sh/",
      "https://example.com/elsewhere",
      "https://klef.sh/docs/",
    ]);
    expect(body).toEqual({
      host: "klef.sh",
      key: INDEXNOW_KEY,
      keyLocation: KEY_LOCATION,
      urlList: ["https://klef.sh/", "https://klef.sh/docs/"],
    });
  });
});

describe("the key file", () => {
  it("is served from public/ and holds exactly the key", () => {
    const file = path.join(import.meta.dirname, "..", "public", `${INDEXNOW_KEY}.txt`);
    expect(readFileSync(file, "utf8")).toBe(INDEXNOW_KEY);
    expect(KEY_LOCATION).toBe(`https://klef.sh/${INDEXNOW_KEY}.txt`);
  });
});
