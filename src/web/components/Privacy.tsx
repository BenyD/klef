import { Link } from "react-router";
import { MarketingDoc, type DocSection } from "./MarketingDoc.tsx";
import { LEGAL, LEGAL_UPDATED } from "../../shared/legal.ts";

// Its details come from src/shared/legal.ts. It describes what the code stores: keep it in step
// with db/migrations when a table is added.

const sections: DocSection[] = [
  {
    id: "who-we-are",
    heading: "Who is responsible",
    body: (
      <p>
        {`${LEGAL.name} runs klef.sh and is responsible for the data described here. Privacy questions and requests go to ${LEGAL.email}.`}
      </p>
    ),
  },
  {
    id: "what-klef-stores",
    heading: "What Klef stores",
    body: (
      <ul>
        <li>
          <strong>Account details.</strong> When you sign in with Google or
          GitHub, Klef receives your name, email address and profile picture.
          If you register a passkey, its public key is stored. A session
          cookie keeps you signed in for 30 days.
        </li>
        <li>
          <strong>Vault metadata.</strong> The names of your workspaces,
          projects and env files are stored in plaintext so the app can show
          navigation before you unlock your vault.
        </li>
        <li>
          <strong>Encrypted content.</strong> The contents of your
          environment files are encrypted on your device before upload. Klef
          stores only ciphertext and cannot decrypt it. See{" "}
          <Link to="/security">how the encryption works</Link>.
        </li>
        <li>
          <strong>Teams.</strong> For a team you are in, Klef stores its name,
          who is in it with which access, and a log of what changed
          (invites, who joined, left or was removed, access changes, key
          rotations and projects moved in or out), which its owner and admins
          can see. Other members see your name, email and
          key fingerprint. An invite stores the invited email address and a
          hash of the invite link, and lapses after 7 days. For each person,
          Klef stores a public key and a fingerprint, and the keys they may
          hold in encrypted form it cannot open.
        </li>
        <li>
          <strong>Secrets you send.</strong> A send link&apos;s contents are
          encrypted in your browser and Klef cannot read them. It stores the
          ciphertext until the last open, expiry or revoke, plus when it was
          sent, when it expires, how many opens it has left, when it was last
          opened and whether it has a passphrase. Which key or file a link
          was for is kept only in your browser. The person who opens it needs
          no account, and Klef stores nothing about them; their IP address is
          used for a minute to limit how often links can be opened.
        </li>
        <li>
          <strong>CLI access tokens.</strong> If you use the CLI, Klef stores
          a hash of each token with its name, when it was created and when it
          was last used. The token itself is shown once and never stored.
        </li>
      </ul>
    ),
  },
  {
    id: "why",
    heading: "Why it is stored",
    body: (
      <p>
        To run the service you signed up for: signing you in, syncing and
        sharing your files, delivering the links you send, and showing your
        vault. That is the whole list. Klef has no advertising, analytics or
        profiling, so there is no other use to describe.
      </p>
    ),
  },
  {
    id: "what-klef-does-not-do",
    heading: "What Klef does not do",
    body: (
      <ul>
        <li>
          No ads, no profiles and no analytics: no page views, session
          recordings or error tracking.
        </li>
        <li>No third-party scripts or CDN fonts; assets are self-hosted.</li>
        <li>No selling, sharing or mining of your data.</li>
        <li>No plaintext secrets on the server, ever, by construction.</li>
        <li>
          No reading your Vercel, GitHub or Cloudflare accounts.{" "}
          <code>klef audit</code> runs your own CLIs on your machine, and
          nothing it sees is sent to Klef.
        </li>
      </ul>
    ),
  },
  {
    id: "who-else",
    heading: "Who else handles data",
    body: (
      <ul>
        <li>
          <strong>Cloudflare</strong> hosts Klef (Workers and D1), sends its
          email and processes traffic under its own privacy terms. Because
          content is end-to-end encrypted, Cloudflare cannot read your files
          either.
        </li>
        <li>
          <strong>Google and GitHub</strong> handle sign-in when you choose
          them, under their own privacy terms.
        </li>
        <li>
          <strong>Klef&apos;s email</strong>, sent through Cloudflare, is a
          welcome, a heads-up when a new device signs in, and team invites
          and changes (someone joined, left or was given access). Cloudflare
          receives the address, the name shown in the email and the email
          itself, never a secret. Klef keeps a note of which one-off emails
          it sent, so none goes twice.
        </li>
      </ul>
    ),
  },
  {
    id: "where-data-lives",
    heading: "On your devices",
    body: (
      <p>
        The browser keeps the unlocked key until auto-lock, and the names of
        the keys and files you sent by link, for the Sent list. The CLI keeps
        its access token in your OS keychain (or a private file where there
        is no keychain). None of it leaves your machine.
      </p>
    ),
  },
  {
    id: "retention",
    heading: "How long it is kept",
    body: (
      <p>
        For as long as your account exists. Deleting a file or project
        removes its versions; deleting your account removes everything Klef
        stores about you. A send&apos;s ciphertext is deleted at its last
        open, expiry or revoke, and its record 7 days after it stops working.
      </p>
    ),
  },
  {
    id: "deleting-your-data",
    heading: "Deleting your data",
    body: (
      <p>
        {`Delete your account in Settings, under Profile. It removes your account, your vault and everything in it at once, and cannot be undone. If you own a team with other people in it, remove them or delete the team first; in teams you only belong to, the keys you held are rotated. If you cannot sign in, email ${LEGAL.email} and we will remove it.`}
      </p>
    ),
  },
  {
    id: "your-rights",
    heading: "Your rights",
    body: (
      <p>
        {`Depending on where you live, you may have the right to see, correct, export or delete the personal data we hold, and to object to how it is used. Export your files from the app at any time; for anything else, email ${LEGAL.email}. You can also complain to your local data protection authority.`}
      </p>
    ),
  },
  {
    id: "changes",
    heading: "Changes",
    body: (
      <p>
        If this policy changes, the date above will be updated, and for a
        change that matters to you we will email you first.
      </p>
    ),
  },
];

export function Privacy() {
  return (
    <MarketingDoc
      kicker="Privacy"
      title="Privacy policy"
      updated={LEGAL_UPDATED}
      lead={
        <>
          Klef is built so the server cannot read your secrets. This page says
          what it does store, why, and who else is involved.
        </>
      }
      sections={sections}
    />
  );
}
