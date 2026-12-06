import { Link } from "react-router";
import { MarketingDoc, type DocSection } from "./MarketingDoc.tsx";
import { LEGAL, LEGAL_UPDATED } from "../../shared/legal.ts";

// Its details come from src/shared/legal.ts.

const sections: DocSection[] = [
  {
    id: "who-we-are",
    heading: "Who we are",
    body: (
      <p>
        {`Klef and klef.sh are run by ${LEGAL.name} ("we", "us"). These terms are an agreement between you and us about using klef.sh and the Klef web app and API. By signing in, you agree to them. Questions go to ${LEGAL.email}.`}
      </p>
    ),
  },
  {
    id: "accounts",
    heading: "Your account",
    body: (
      <>
        <p>
          You sign in with Google, GitHub or a passkey. An account is for one
          person. Keep your sign-in methods secure; you are responsible for
          what happens under your account, including what CLI access tokens
          you create allow.
        </p>
        <p>You must be old enough to agree to these terms where you live, and at least 16.</p>
      </>
    ),
  },
  {
    id: "your-keys",
    heading: "Your keys, your responsibility",
    body: (
      <p>
        Klef is <Link to="/security">zero-knowledge by design</Link>: your
        master passphrase and recovery key never reach the server, and we
        cannot read what you store. If you lose both, your data cannot be
        recovered by anyone, including us. Keep the recovery key somewhere
        safe, and keep your own copy of anything you cannot afford to lose.
      </p>
    ),
  },
  {
    id: "acceptable-use",
    heading: "Acceptable use",
    body: (
      <p>
        Use Klef for your own and your team&apos;s environment files and
        secrets. Do not use it, or its send links, to store or distribute
        illegal content, malware, spam or phishing, to attack or overload the
        service, to try to reach other people&apos;s data, or to resell the
        hosted service. We may suspend or remove accounts that do.
      </p>
    ),
  },
  {
    id: "teams-and-sends",
    heading: "Sharing with others",
    body: (
      <>
        <p>
          A team&apos;s owner and admins decide who is in it and what each
          person can open, and are responsible for that choice. Anyone you
          give access to, or send a link to, can keep what they open: removing
          someone stops them reading anything new, and an expired or revoked
          link stops working, but neither takes back what was already seen.
          Rotate a value at its provider if that matters.
        </p>
        <p>
          A team belongs to its owner. If you own a team with other people in
          it, remove them or delete the team before deleting your account.
        </p>
      </>
    ),
  },
  {
    id: "cli-and-agents",
    heading: "The CLI and coding agents",
    body: (
      <p>
        The Klef CLI is built so a coding agent can run it without seeing a
        value, but the agent still acts on your behalf, and files the CLI
        writes are ordinary plaintext files on your disk. You are responsible
        for what you let an agent do. <code>klef audit</code> runs your own{" "}
        <code>vercel</code>, <code>gh</code> and <code>wrangler</code> tools,
        whose own terms apply.
      </p>
    ),
  },
  {
    id: "free",
    heading: "Free of charge",
    body: (
      <p>
        Klef is free. klef.sh has no paid plans and no limits on workspaces,
        projects, teams or the people in them, and nothing is ever charged.
      </p>
    ),
  },
  {
    id: "self-hosting",
    heading: "Self-hosting",
    body: (
      <p>
        Klef is open source, so you can run the server on your own Cloudflare
        account instead of using klef.sh. A deployment you run is yours to
        operate, secure and back up; we have no access to it, and these terms
        cover klef.sh, not your deployment.
      </p>
    ),
  },
  {
    id: "open-source",
    heading: "Open-source code",
    body: (
      <p>
        The Klef CLI and encryption core are open source under the{" "}
        <a href="https://github.com/BenyD/klef/blob/main/LICENSE" target="_blank" rel="noreferrer">
          MIT license
        </a>
        , which governs that code. Nothing in these terms limits what it
        allows.
      </p>
    ),
  },
  {
    id: "your-data",
    heading: "Your data and analytics",
    body: (
      <p>
        Your secrets are encrypted on your device and we cannot read them.
        To find bugs and improve the site, klef.sh sends PostHog anonymous
        page views and errors, plus clicks and session recordings on the
        public pages only, never inside your vault. The{" "}
        <Link to="/privacy">privacy policy</Link> lists exactly what is sent
        and what is not.
      </p>
    ),
  },
  {
    id: "availability",
    heading: "Availability and changes to the service",
    body: (
      <p>
        We work to keep klef.sh available but do not guarantee it, and there
        is no SLA. Features may change. You can export any file at any time.
        If we ever shut klef.sh down, we will give at least 30 days' notice
        by email so you can export your files.
      </p>
    ),
  },
  {
    id: "ending",
    heading: "Ending your use",
    body: (
      <p>
        You can stop using Klef and delete your account at any time; the{" "}
        <Link to="/privacy">privacy policy</Link> says what it removes. We
        may suspend or close an account that breaks these terms, and will
        tell you why unless the law or the safety of the service prevents it.
      </p>
    ),
  },
  {
    id: "no-warranty",
    heading: "No warranty, and limits on liability",
    body: (
      <>
        <p>
          Klef is provided "as is" and "as available", without warranty of any
          kind, express or implied, including fitness for a particular purpose.
        </p>
        <p>
          To the maximum extent the law allows, we are not liable for lost
          data, lost profits or any indirect, incidental or consequential
          damages arising from Klef. Our total liability for any claim is
          limited to what you paid us in the 12 months before it. Nothing
          here limits liability that cannot be limited by law, or your rights
          as a consumer where you live.
        </p>
      </>
    ),
  },
  {
    id: "law",
    heading: "Governing law",
    body: <p>{`These terms are governed by the laws of ${LEGAL.jurisdiction}, and the courts of ${LEGAL.courts} hear any dispute, unless the law where you live gives you the right to bring it there.`}</p>,
  },
  {
    id: "changes",
    heading: "Changes to these terms",
    body: (
      <p>
        We may update these terms as Klef changes; the date above changes
        when they do. For a change that matters to you, we will email you
        before it takes effect. Using Klef after a change means you accept
        the new terms.
      </p>
    ),
  },
  {
    id: "contact",
    heading: "Contact",
    body: <p>{`${LEGAL.name}. Email ${LEGAL.email}.`}</p>,
  },
];

export function Terms() {
  return (
    <MarketingDoc
      kicker="Terms"
      title="Terms of service"
      updated={LEGAL_UPDATED}
      lead={
        <>
          The agreement for using klef.sh, in plain words. Klef shares and
          syncs end-to-end encrypted .env files, and is free and open source.
        </>
      }
      sections={sections}
    />
  );
}
