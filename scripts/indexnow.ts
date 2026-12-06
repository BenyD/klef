// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Tells IndexNow (Bing, Yandex, Seznam, Naver, Yep) about every public page
// after a deploy, so they recrawl it within minutes instead of whenever they
// next read the sitemap. Bing's index also feeds Copilot and ChatGPT search.
//
//   node scripts/indexnow.ts [dist/client]
//
// Run by .github/workflows/deploy.yml after `wrangler deploy`. The URL list is
// read from the built sitemaps, so a new page is covered without editing this.
// The key is public by design: the engines fetch public/<key>.txt to check
// that whoever pinged them controls the host.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const HOST = "klef.sh";
export const INDEXNOW_KEY = "8848893c34033e8b092cf72b6c343a9a";
export const KEY_LOCATION = `https://${HOST}/${INDEXNOW_KEY}.txt`;
export const ENDPOINT = "https://api.indexnow.org/indexnow";
// The marketing pages' sitemap, then the docs' (both in robots.txt).
export const SITEMAPS = ["sitemap.xml", "docs/sitemap.xml"];

/** Every <loc> in a sitemap, in order. */
export function sitemapUrls(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
}

/** The IndexNow POST body: only URLs on our own host, each once. */
export function indexNowPayload(urls: string[]) {
  const own = urls.filter((u) => new URL(u).host === HOST);
  return {
    host: HOST,
    key: INDEXNOW_KEY,
    keyLocation: KEY_LOCATION,
    urlList: [...new Set(own)],
  };
}

async function main(dir: string) {
  const urls = SITEMAPS.flatMap((file) => sitemapUrls(readFileSync(path.join(dir, file), "utf8")));
  const payload = indexNowPayload(urls);
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload),
  });
  // 200 and 202 both mean accepted (202: the key is still being checked).
  if (res.status !== 200 && res.status !== 202) {
    console.error(`IndexNow answered ${res.status}: ${await res.text()}`);
    process.exit(1);
  }
  console.log(`IndexNow accepted ${payload.urlList.length} URLs (${res.status})`);
}

// Run, not imported (the tests import the helpers).
if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv[2] ?? "dist/client");
