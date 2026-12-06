// SPDX-License-Identifier: AGPL-3.0-or-later
//
// /contact: where each kind of message goes. Questions, bugs and security
// reports go through GitHub; anything private goes to the one email address.
// Static and prerendered: no form, nothing is sent from this page.

import type { ReactNode } from "react";
import { MarketingLayout } from "./MarketingLayout.tsx";
import { LEGAL } from "../../shared/legal.ts";

const REPO = "https://github.com/BenyD/klef";

const ROUTES: { id: string; heading: string; body: ReactNode }[] = [
  {
    id: "questions",
    heading: "Questions and help",
    body: (
      <>
        Ask in{" "}
        <a href={`${REPO}/discussions`} target="_blank" rel="noreferrer">
          GitHub Discussions
        </a>
        . Setup, self-hosting, how something works: the answer stays there for the next person.
      </>
    ),
  },
  {
    id: "bugs",
    heading: "Bugs",
    body: (
      <>
        Open an issue on{" "}
        <a href={`${REPO}/issues`} target="_blank" rel="noreferrer">
          GitHub Issues
        </a>{" "}
        with the steps to reproduce it. Leave real secrets out.
      </>
    ),
  },
  {
    id: "security",
    heading: "Security reports",
    body: (
      <>
        Report a vulnerability privately, never in a public issue. Follow the{" "}
        <a href={`${REPO}/security`} target="_blank" rel="noreferrer">
          security policy
        </a>{" "}
        (SECURITY.md) and use &ldquo;Report a vulnerability&rdquo; on the repository&apos;s Security tab.
      </>
    ),
  },
  {
    id: "private",
    heading: "Privacy, legal and anything private",
    body: (
      <>
        Email <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>. A person reads it and replies.
      </>
    ),
  },
];

export function Contact() {
  return (
    <MarketingLayout>
      <main className="m-main">
        <header className="m-wrap m-page-head">
          <p className="m-label">Contact</p>
          <h1>Where to ask, report or write.</h1>
          <p className="m-lede" style={{ fontSize: 18 }}>
            Klef is open source, so questions and bugs are handled in the open on GitHub. Anything private goes to
            email.
          </p>
        </header>

        <section className="m-wrap m-contact" aria-label="Ways to get in touch">
          <ul className="m-contact-list">
            {ROUTES.map((r) => (
              <li key={r.id} id={r.id}>
                <h2>{r.heading}</h2>
                <p>{r.body}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </MarketingLayout>
  );
}
