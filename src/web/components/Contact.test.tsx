// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router";
import { renderToString } from "react-dom/server";
import { Contact } from "./Contact.tsx";
import { LEGAL } from "../../shared/legal.ts";
import { MARKETING_PAGES } from "../lib/seo.ts";

const html = () =>
  renderToString(
    <MemoryRouter initialEntries={["/contact"]}>
      <Contact />
    </MemoryRouter>,
  )
    // React separates adjacent text nodes with comments when it renders to a string.
    .replace(/<!-- -->/g, "");

describe("/contact", () => {
  it("prerenders, has an SEO entry and no em dashes", () => {
    expect(html()).not.toMatch(/[–—]/);
    expect(MARKETING_PAGES["/contact"]).toBeDefined();
  });

  it("points to the four places a message goes", () => {
    const out = html();
    expect(out).toContain('href="https://github.com/BenyD/klef/discussions"');
    expect(out).toContain('href="https://github.com/BenyD/klef/issues"');
    expect(out).toContain('href="https://github.com/BenyD/klef/security"');
    expect(out).toContain(`href="mailto:${LEGAL.email}"`);
  });

  // The form is gone: nothing on the page may post anywhere.
  it("has no form", () => {
    const out = html();
    expect(out).not.toMatch(/<form|<input|<textarea|\/api\/contact/);
  });
});
