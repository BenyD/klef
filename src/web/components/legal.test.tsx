import { describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router";
import { renderToString } from "react-dom/server";
import type { ComponentType } from "react";
import { Terms } from "./Terms.tsx";
import { Privacy } from "./Privacy.tsx";
import { LEGAL, hasPlaceholders } from "../../shared/legal.ts";
import { MARKETING_PAGES } from "../lib/seo.ts";

const html = (Page: ComponentType, path = "/") =>
  renderToString(
    <MemoryRouter initialEntries={[path]}>
      <Page />
    </MemoryRouter>,
  )
    // React separates adjacent text nodes with comments when it renders to a string.
    .replace(/<!-- -->/g, "");

const PAGES: [string, ComponentType][] = [
  ["/terms", Terms],
  ["/privacy", Privacy],
];

describe("legal pages", () => {
  it.each(PAGES)("%s prerenders, has an SEO entry and no em dashes", (path, Page) => {
    const out = html(Page, path);
    expect(out).not.toMatch(/[–—]/);
    expect(MARKETING_PAGES[path]).toBeDefined();
  });

  it("fills every page from the one set of legal details", () => {
    for (const Page of [Terms, Privacy]) expect(html(Page)).toContain(LEGAL.email);
    expect(html(Terms)).toContain(`the laws of ${LEGAL.jurisdiction}, and the courts of ${LEGAL.courts}`);
  });

  // Klef is free, so neither page may describe a payment or a processor.
  it("describes no payments or payment processor", () => {
    for (const Page of [Terms, Privacy]) {
      expect(html(Page)).not.toMatch(/merchant of record|subscription|payment/i);
    }
  });

  // The pages are live, so no placeholder may ship.
  it("has every legal detail filled in", () => {
    expect(hasPlaceholders()).toBe(false);
  });
});
