import type { ReactNode } from "react";
import { Link } from "react-router";
import { Check, Minus, X } from "lucide-react";
import { Closing } from "./Closing.tsx";
import { MarketingLayout } from "./MarketingLayout.tsx";

// /compare: how Klef stands against the other ways people keep .env files,
// and the questions that come with that. Moved off the landing page so the
// landing stays short.

// Category-level and checkable on purpose: no competitor is named in the
// table, and every cell is a property of the kind of tool, including the rows
// Klef loses.
const COLUMNS = [
  "Klef",
  "Secrets manager",
  "Password manager",
  ".env in git",
  "Pasting in chat",
] as const;

/** How a kind of tool does on a row: the mark in front of the cell's words. */
type Mark = "yes" | "part" | "no";
/** A mark and a few words. Klef's words show; the others' are the mark's explanation on hover and to screen readers. */
type Cell = [Mark, string];
type Cells = [Cell, Cell, Cell, Cell, Cell];

const MARK_LABEL: Record<Mark, string> = { yes: "Yes", part: "Partly", no: "No" };

// Read across a row by its marks; only Klef's column carries words, kept to
// a few. Each other cell's words explain its mark on hover.
const ROWS: { label: string; cells: Cells }[] = [
  {
    label: "Only you can decrypt",
    cells: [
      ["yes", "Only your devices"],
      ["no", "Usually the provider can too"],
      ["yes", "Only your devices"],
      ["part", "Whoever holds the private key"],
      ["no", "Anyone who can read the chat"],
    ],
  },
  {
    label: "Quick to set up",
    cells: [
      ["yes", "One command per repo"],
      ["part", "Workspace, projects and tokens"],
      ["part", "An app on every machine"],
      ["part", "A key to place per environment"],
      ["yes", "Nothing to set up"],
    ],
  },
  {
    label: "Safe for coding agents",
    cells: [
      ["yes", "Never prints a value"],
      ["no", "Its CLI can print values"],
      ["no", "Its CLI can print a value"],
      ["no", "The key decrypts everything"],
      ["no", "The value is in the transcript"],
    ],
  },
  {
    label: "No secrets file on disk",
    cells: [
      ["yes", "klef run, output redacted"],
      ["part", "Injected, but output is not redacted"],
      ["yes", "Injected, output masked"],
      ["part", "Injected, but output is not redacted"],
      ["no", "Not possible"],
    ],
  },
  {
    label: "Agent asks for a missing key",
    cells: [
      ["yes", "klef ask, you type it"],
      ["part", "You add it, then tell the agent"],
      ["part", "You copy it into a file"],
      ["part", "You decrypt, edit and re-encrypt"],
      ["no", "It stays in the transcript"],
    ],
  },
  {
    label: "Teams, CI and rotation",
    cells: [
      ["part", "Teams, not CI"],
      ["yes", "Yes"],
      ["part", "On paid plans"],
      ["part", "CI, through the key"],
      ["no", "No"],
    ],
  },
  {
    label: "Survives the service closing",
    cells: [
      ["yes", "Export, or self-host"],
      ["part", "Export, then migrate"],
      ["part", "Export, then migrate"],
      ["yes", "Nothing to close"],
      ["yes", "Nothing to close"],
    ],
  },
  {
    label: "Free to start",
    cells: [
      ["yes", "Free and open source"],
      ["part", "Free tiers, then per seat"],
      ["no", "Paid subscription"],
      ["yes", "Free and open source"],
      ["yes", "Free"],
    ],
  },
];

export const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: "Why not Doppler or Infisical?",
    a: (
      <>
        They serve secrets to CI and production, which means their servers can
        decrypt them. Klef trades that away: it is for developers and small
        teams sharing env files across their machines, and its server cannot
        read a value.
      </>
    ),
  },
  {
    q: "What can my coding agent see?",
    a: (
      <>
        Through Klef, key names and counts, never values. <code>klef run</code>{" "}
        starts your app with the env injected and redacts the values from its
        output, so nothing has to be on disk. When it needs a key you haven't
        stored, <code>klef ask</code> opens the file in Klef for you to fill
        in, so you never paste it into the chat. Once <code>pull</code> writes a
        file, it is an ordinary file that any process running as you could
        open; the skill and rule that setup installs tell your agent not to.
      </>
    ),
  },
  {
    q: "Why not my password manager?",
    a: (
      <>
        It works, and for many people it is enough. Klef adds the parts a
        password manager does not: the file comes back byte for byte, you see
        a line diff before each save, every save is a version, and the CLI is
        built never to print a value.
      </>
    ),
  },
  {
    q: "What if I forget my passphrase?",
    a: (
      <>
        Use the recovery key Klef showed you once at setup. If you lose both,
        the data cannot be recovered by anyone, including Klef. That is what
        end-to-end encryption means.
      </>
    ),
  },
  {
    q: "What does the server store?",
    a: (
      <>
        Your account, the names of your workspaces, projects and files, a
        wrapped copy of your key, and ciphertext. Key names inside your files
        are encrypted with the values. <Link to="/security">The details</Link>.
      </>
    ),
  },
  {
    q: "What do I need to run the CLI?",
    a: (
      <>
        Node 22.18 or later. Run <code>npx @klefsh/cli setup</code> in a repo,
        or install it with <code>npm install -g @klefsh/cli</code> to get a{" "}
        <code>klef</code> command. It runs on macOS, Linux and Windows, though
        on Windows <code>klef unlock</code> is not available yet, so each
        command asks for the passphrase.
      </>
    ),
  },
  {
    q: "What if klef.sh goes away?",
    a: (
      <>
        Export any file from the app at any time, and your env files already
        live on your machines as ordinary files. Klef is open source, so the
        blob format can be read without klef.sh, and you can{" "}
        <a href="/docs/guides/self-hosting/">self-host the whole server</a> on
        your own Cloudflare account.
      </>
    ),
  },
  {
    q: "Is it for teams?",
    a: (
      <>
        Yes, and teams are free: invite people as admins or members, with
        access per environment, and keys that rotate when someone leaves. The
        server still cannot read a thing.
      </>
    ),
  },
  {
    q: "Can I send a secret to someone who does not use Klef?",
    a: (
      <>
        Yes. Send one value, a few keys or a whole <code>.env</code> file as a
        link that opens in any browser with no account. It is encrypted in
        your browser under a key that lives only in the link, opens as many
        times as you choose (once by default), and expires after 15 minutes
        to 30 days. Add a passphrase so a leaked link alone is not enough.
      </>
    ),
  },
  {
    q: "What does it cost?",
    a: (
      <>
        Nothing. Klef is free and open source, with no limits and no paid
        plans. Use it on klef.sh, or{" "}
        <a href="/docs/guides/self-hosting/">self-host it on your own Cloudflare account</a>.
        No ads, and nothing inside your vault is ever recorded.
      </>
    ),
  },
];

export function Compare() {
  return (
    <MarketingLayout>
      <main className="m-main">
        <header className="m-wrap m-page-head">
          <p className="m-label">Compare</p>
          <h1>Built for developers and small teams, not CI.</h1>
          <p className="m-lede m-page-lede">
            If you need secrets injected into CI and production, a hosted
            secrets manager is the right tool. Klef gives that up so its
            server can never read your files, yours or your team&apos;s.
          </p>
        </header>

        <section className="m-wrap" aria-label="Comparison">
          <p className="m-legend" aria-hidden="true">
            <span className="m-legend-hint">Hover a mark for why.</span>
            {(["yes", "part", "no"] as const).map((mark) => (
              <span key={mark}>
                <MarkIcon mark={mark} />
                {MARK_LABEL[mark]}
              </span>
            ))}
          </p>
          <div className="m-table-wrap">
            <table className="m-table">
              <thead>
                <tr>
                  <td />
                  {COLUMNS.map((c, i) => (
                    <th key={c} scope="col" className={i === 0 ? "m-us" : undefined}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    {row.cells.map(([mark, text], i) =>
                      i === 0 ? (
                        <td key={i} className="m-us">
                          <span className="m-verdict">
                            <MarkIcon mark={mark} />
                            <span>{text}</span>
                          </span>
                        </td>
                      ) : (
                        <td key={i} className="m-mark-cell" title={text}>
                          <MarkIcon mark={mark} />
                          <span className="sr-only">{text}</span>
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="m-wrap m-section m-faq-section" aria-labelledby="faq-title">
          <div className="m-faq-head">
            <h2 id="faq-title" className="m-h2">
              Questions
            </h2>
            <p className="m-lede">What people ask before they trust a vault with their .env files.</p>
            <Link to="/security" className="m-text-link">
              Read the security model <span aria-hidden="true">&#8594;</span>
            </Link>
          </div>
          <div className="m-faq">
            {FAQ.map((item, i) => (
              <details key={item.q} className="m-faq-item" open={i === 0}>
                <summary>
                  {item.q}
                  <span className="m-faq-icon" aria-hidden="true" />
                </summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>
        <Closing />
      </main>
    </MarketingLayout>
  );
}

/** The mark before a cell's words, with its meaning for screen readers. */
function MarkIcon({ mark }: { mark: Mark }) {
  const Icon = mark === "yes" ? Check : mark === "part" ? Minus : X;
  return (
    <span className={`m-mark m-mark-${mark}`} role="img" aria-label={MARK_LABEL[mark]}>
      <Icon aria-hidden="true" />
    </span>
  );
}
