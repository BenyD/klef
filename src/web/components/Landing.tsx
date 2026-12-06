import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router";
import {
  ArrowRight,
  BookOpen,
  Bot,
  Box,
  ChevronsUpDown,
  Code,
  Copy,
  Download,
  GitCompare,
  History,
  Import,
  KeyRound,
  LayoutGrid,
  Lock,
  PanelLeft,
  Plus,
  Save,
  Search,
  Send,
  Table2,
  Users,
  X,
} from "lucide-react";
import { GitHubIcon, MarketingLayout } from "./MarketingLayout.tsx";
import { OnboardAgentPill } from "./AgentPrompts.tsx";
import { PixelField } from "./PixelField.tsx";
import { Reveal } from "./Reveal.tsx";
import { Closing, CopyButton, SETUP } from "./Closing.tsx";
import { siClaude, siCursor } from "simple-icons";
import { Cmd, Done, StepTabs } from "./LandingTerminal.tsx";

// The landing page: a hero, two sections and a closing line. The detail
// lives on its own pages (/compare, /security, /docs). Every transcript is
// the CLI's real output and none shows a value, because the CLI never prints
// one. The page is prerendered, so nothing here touches a browser API at
// render time.

export function Landing() {
  return (
    <MarketingLayout>
      <main className="m-main">
        <Hero />
        <Evidence />
        <Showcase />
        <HowItWorks />
        <Agents />
        <Closing />
      </main>
    </MarketingLayout>
  );
}

function Hero() {
  return (
    <section className="m-hero" aria-labelledby="hero-title">
      <div className="m-grid" aria-hidden="true">
        <PixelField className="m-hero-field" cell={32} cols={34} rows={18} count={110} seed={11} />
      </div>

      <div className="m-wrap m-hero-grid">
        <div className="m-hero-copy">
          <a
            href="https://github.com/BenyD/klef"
            data-attr="github"
            target="_blank"
            rel="noreferrer"
            className="m-label m-eyebrow m-beat"
          >
            <GitHubIcon />
            Free and open source
          </a>
          <h1 id="hero-title" className="m-beat">
            Your .env files, in sync on every machine.{" "}
            <span className="m-nowrap">
              Readable only by <mark className="m-hl">you</mark>.
            </span>
          </h1>
          <p className="m-hero-lead m-beat">
            One encrypted vault for every project's <code>.env</code> files,
            shared with your team and pulled wherever you code. The CLI never prints a value, so your
            coding agents can sync without seeing a secret.
          </p>
          <div className="m-actions-row m-beat">
            <Link to="/auth" data-attr="cta-get-started" className="m-btn m-btn-ink">
              Get started free
              <ArrowRight className="m-arrow" />
            </Link>
            <OnboardAgentPill />
          </div>
          <div className="m-beat m-hero-tools">
            <ManualSetup />
          </div>
        </div>

        <HeroStage />
      </div>
    </section>
  );
}

const GITGUARDIAN = "https://blog.gitguardian.com/the-state-of-secrets-sprawl-2026/";

/**
 * Three numbers under the hero, each with its source and year. The first
 * two are quoted from GitGuardian's State of Secrets Sprawl 2026 (checked
 * against the page on 27 Oct 2026; the leak-rate figure there is measured on
 * Claude Code-assisted commits). The third is Klef's own answer.
 */
function Evidence() {
  return (
    <section className="m-evidence" aria-labelledby="evidence-title">
      <div className="m-wrap">
        <Reveal className="m-evidence-grid">
          <div className="m-evidence-lead">
            <p className="m-label">Why now</p>
            <h2 id="evidence-title">
              Agents leak secrets twice as often. Klef lets yours sync .env
              files without ever seeing a value.
            </h2>
            <Link to="/compare" className="m-evidence-link">
              How Klef compares
              <ArrowRight />
            </Link>
          </div>
          <ul className="m-stats">
            <li>
              <b>28.65M</b>
              <span>new hardcoded secrets reached public GitHub in 2025, up 34% in a year.</span>
              <a href={GITGUARDIAN} target="_blank" rel="noreferrer">
                GitGuardian, 2026
              </a>
            </li>
            <li>
              <b>2&times;</b>
              <span>
                Commits written with a coding agent leaked secrets at 3.2%, against a 1.5%
                baseline.
              </span>
              <a href={GITGUARDIAN} target="_blank" rel="noreferrer">
                GitGuardian, 2026
              </a>
            </li>
            <li>
              <b>0</b>
              <span>
                values the Klef CLI prints, and <code>klef run</code> redacts them from your
                app's output.
              </span>
              <Link to="/security">How Klef does it</Link>
            </li>
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

/**
 * A grey bar where a word would be. A shot spends its real words on the one
 * thing it is about (see "Product shots" in DESIGN.md); the edges keep their
 * structure and lose their copy.
 */
function Ph({ w }: { w: number }) {
  return <span className="m-ph" style={{ width: w }} />;
}

/** Key rows: a real name, or the width of a bar standing in for one. */
const VAULT_ROWS: [string | number, number][] = [
  ["DATABASE_URL", 9],
  ["STRIPE_SECRET_KEY", 12],
  ["OPENAI_API_KEY", 10],
  [96, 8],
  [72, 11],
  [112, 9],
];

/**
 * The product, drawn once: the app with a file open, large enough to run
 * off the page's right edge, and the CLI's last line in a small terminal in
 * front of its corner. The file's name and its keys are the only words.
 */
function HeroStage() {
  return (
    <div className="m-stage" aria-hidden="true">
      <div className="m-shot m-app m-stage-lead">
        <div className="m-shot-body">
          <VaultCard />
        </div>
      </div>
      <div className="m-shot m-shot-term m-stage-side">
        <div className="m-shot-bar">
          <span className="m-shot-dot" />
          <span className="m-shot-dot" />
          <span className="m-shot-dot" />
        </div>
        <pre className="m-term m-term-sm">
          <Cmd>klef sync</Cmd>
          <Done>Wrote 9 variables to .env.production</Done>
        </pre>
      </div>
    </div>
  );
}

/**
 * The app's sidebar in outline: workspace switcher, the search field, the
 * two fixed rows, a project tree with its files, and the user row at the
 * foot, every label a bar.
 */
function Sidebar() {
  return (
    <aside className="m-app-side">
      <div className="m-app-ws">
        <span className="m-app-tile" />
        <Ph w={64} />
        <ChevronsUpDown />
      </div>
      <div className="m-app-search">
        <Search />
      </div>
      <ul className="m-app-nav">
        <li>
          <LayoutGrid />
          <Ph w={64} />
        </li>
        <li>
          <KeyRound />
          <Ph w={52} />
        </li>
      </ul>
      <p className="m-app-group">
        <Ph w={44} />
        <Plus />
      </p>
      <ul className="m-app-tree">
        <li className="m-app-open">
          <Box />
          <Ph w={56} />
        </li>
        <li className="m-app-file m-app-active">
          <Ph w={80} />
        </li>
        <li>
          <Box />
          <Ph w={36} />
        </li>
      </ul>
      <div className="m-app-foot">
        <div className="m-app-user">
          <span className="m-app-avatar" />
          <Ph w={60} />
        </div>
        <span className="m-app-lock">
          <Lock />
        </span>
      </div>
    </aside>
  );
}

/** The content header: sidebar trigger, then the breadcrumb. */
function AppHead({ children }: { children: ReactNode }) {
  return (
    <div className="m-app-head">
      <PanelLeft className="m-app-trigger" />
      {children}
    </div>
  );
}

/** The file crumb: its name, and the switcher between the project's files. */
function FileCrumb() {
  return (
    <b className="m-app-crumb m-mono m-app-crumb-file">
      <span>.env.production</span>
      <ChevronsUpDown />
    </b>
  );
}

/** The open-file tabs: the active one raised, with its close button. */
function FileTabs() {
  return (
    <div className="m-app-tabs">
      <span className="m-app-tab m-app-tab-active">
        <Ph w={80} />
        <X />
      </span>
    </div>
  );
}

/** The file's toolbar: code or table, the icon actions, Save version. */
function FileToolbar() {
  return (
    <div className="m-app-bar">
      <span className="m-seg">
        <span>
          <Code />
        </span>
        <span className="is-on">
          <Table2 />
        </span>
      </span>
      <span className="m-app-bar-end">
        <span className="m-btn-group">
          <Copy />
          <Download />
          <Bot />
          <History />
        </span>
        <span className="m-app-save">
          <Save />
        </span>
      </span>
    </div>
  );
}

/** The key table: KEY = masked value, then the row that adds one. */
function KeyTable({ rows }: { rows: [string | number, number][] }) {
  return (
    <ul className="m-env">
      {rows.map(([key, n], r) => (
        <li key={r} style={{ "--d": `${120 + r * 50}ms` } as CSSProperties}>
          {typeof key === "string" ? <span className="m-env-key">{key}</span> : <Ph w={key} />}
          <span className="m-env-eq">=</span>
          <span className="m-env-val">{"•".repeat(n)}</span>
        </li>
      ))}
      <li className="m-env-add">
        <Plus />
        <Ph w={32} />
      </li>
    </ul>
  );
}

/** A file open: tabs for the open files, then the key table, values masked. */
function VaultCard() {
  return (
    <>
      <Sidebar />
      <div className="m-app-panel">
        <AppHead>
          <FileCrumb />
        </AppHead>
        <FileTabs />
        <FileToolbar />
        <KeyTable rows={VAULT_ROWS} />
      </div>
    </>
  );
}

function HowItWorks() {
  return (
    <section className="m-section" id="how-it-works" aria-labelledby="how-title">
      <div className="m-wrap">
        <Reveal className="m-section-head">
          <div>
            <p className="m-label">How it works</p>
            <h2 id="how-title" className="m-h2">
              One command per repo.
              <br />
              One per new machine.
            </h2>
            <p className="m-lede">
              Setup links a checkout to its files. Sync works out which side
              changed.
            </p>
          </div>
          <Link to="/docs/quickstart/" className="m-btn m-btn-soft">
            <BookOpen />
            Quickstart
          </Link>
        </Reveal>
        <Reveal delay={80}>
          <StepTabs />
        </Reveal>
      </div>
    </section>
  );
}

// The stair into the dark band: blocks on a --px grid (24px, 16px on
// phones), as [column, height in cells], stepping down from each corner.
const STAIR_LEFT: [number, number][] = [
  [0, 2],
  [1, 2],
  [2, 1],
  [3, 1],
  [5, 1],
  [8, 1],
];
const STAIR_RIGHT: [number, number][] = [
  [0, 2],
  [1, 1],
  [2, 1],
  [4, 1],
  [7, 1],
];

/** The stepped pixel edge where the page turns dark, and back again. */
function PixelEdge({ flip }: { flip?: boolean }) {
  return (
    <div className={flip ? "m-edge m-edge-flip" : "m-edge"} aria-hidden="true">
      {STAIR_LEFT.map(([c, h]) => (
        <i key={`l${c}`} style={{ left: `calc(var(--px) * ${c})`, height: `calc(var(--px) * ${h})` }} />
      ))}
      {STAIR_RIGHT.map(([c, h]) => (
        <i key={`r${c}`} style={{ right: `calc(var(--px) * ${c})`, height: `calc(var(--px) * ${h})` }} />
      ))}
    </div>
  );
}

const CLAUDE_PLUGIN_INSTALL = "/plugin install klef --marketplace BenyD/klef";

function Agents() {
  return (
    <>
      <PixelEdge />
      <section className="m-dark" id="agents" aria-labelledby="agents-title">
        <div className="m-wrap">
          <Reveal className="m-section-head">
            <div>
              <p className="m-label">For coding agents</p>
              <h2 id="agents-title" className="m-h2">
                Agents never see your secrets.
                <br />
                <span className="m-dark-quiet">Your agent runs Klef. You hold the key.</span>
              </h2>
            </div>
            <Link to="/docs/guides/coding-agents/" className="m-btn m-btn-paper">
              <Bot />
              Agent guide
            </Link>
          </Reveal>

          <Reveal className="m-band-grid" delay={80}>
            {/* Claude Code's own layout (welcome box, a bullet per tool call
                and reply, output hung under a corner, the input box) around
                klef's real output: ask's lines (src/cli/commands/ask.ts),
                then run, whose output has the value masked. */}
            <div className="m-session-stage">
              <div className="m-session-win">
                <div className="m-session-bar" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <span className="m-session-title">~/code/acme &mdash; claude</span>
                </div>
                <pre className="m-session">
                  <span className="m-cc-welcome">
                    <span className="m-ln">
                      <span className="m-cc-mark">&#10043;</span> Welcome to <b>Claude Code</b>!
                    </span>
                    <span className="m-ln m-faint">  cwd: ~/code/acme</span>
                  </span>
                  <span className="m-ln m-you">&gt; add a Stripe test checkout</span>
                  <span className="m-ln m-say">
                    <i>&#9210;</i>It needs STRIPE_SECRET_KEY, which .env.local doesn&apos;t have.
                    I&apos;ll ask for it through Klef, so it never goes through this chat.
                  </span>
                  <span className="m-ln m-tool">
                    <i>&#9210;</i>Bash(klef ask STRIPE_SECRET_KEY --reason &quot;Stripe test checkout&quot;)
                  </span>
                  <span className="m-ln m-out">
                    <i>&#9151;</i>Set it in your browser, not in chat: <span className="m-cc-link">https://klef.sh/app?file=&hellip;</span>
                  </span>
                  <span className="m-ln m-out">
                    <span className="m-ok">&#10003;</span> STRIPE_SECRET_KEY is set in the vault and in .env.local
                  </span>
                  <span className="m-ln m-tool">
                    <i>&#9210;</i>Bash(klef run -- node scripts/checkout-test.js)
                  </span>
                  <span className="m-ln m-out">
                    <i>&#9151;</i>Using Stripe key <span className="m-cc-redacted">[klef:redacted]</span>
                  </span>
                  <span className="m-ln m-out">Created checkout session cs_test_a1Kq&hellip;</span>
                  <span className="m-ln m-say">
                    <i>&#9210;</i>Checkout works. I used the key without ever seeing it.
                  </span>
                  <span className="m-cc-input">
                    <span className="m-ln">
                      &gt; <span className="m-cc-caret" />
                    </span>
                  </span>
                  <span className="m-ln m-cc-hint">  ? for shortcuts</span>
                </pre>
              </div>
            </div>

            <ul className="m-facts">
              <li>
                <p className="m-label">Never printed</p>
                <h3>No value, ever</h3>
                <p>
                  No <code>klef get</code>, no <code>--print</code>. Pull writes the
                  file and reports a count.
                </p>
              </li>
              <li>
                <p className="m-label">Missing key</p>
                <h3>Asked in the browser</h3>
                <p>
                  <code>klef ask</code> opens a page with just the keys it needs. The
                  agent only learns that they are set.
                </p>
              </li>
              <li>
                <p className="m-label">Setup</p>
                <h3>Taught once</h3>
                <p>A plugin for Claude Code and Cursor, or a skill and rule in the repo.</p>
              </li>
            </ul>
          </Reveal>

          {/* The plugins: the same skills for both agents, from the repo's
              plugins/klef. Marks from simple-icons, as in the
              hero's agent pill. */}
          <Reveal className="m-plugins" delay={120}>
            <h3 className="m-plugins-title">Use it inside your agent</h3>
            <div className="m-plugins-grid">
              <div className="m-plugin">
                <span className="m-plugin-mark" style={{ color: `#${siClaude.hex}` }} aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="20" height="20">
                    <path d={siClaude.path} fill="currentColor" />
                  </svg>
                </span>
                <div className="m-plugin-body">
                  <h4>Claude Code</h4>
                  <p>The Klef skill in every project, and /klef:setup to link a repo.</p>
                  <span className="m-plugin-cmd">
                    <code>{CLAUDE_PLUGIN_INSTALL}</code>
                    <CopyButton text={CLAUDE_PLUGIN_INSTALL} label="Copy the Claude Code install command" attr="copy-claude-plugin" />
                  </span>
                </div>
              </div>
              <div className="m-plugin">
                <span className="m-plugin-mark" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="20" height="20">
                    <path d={siCursor.path} fill="currentColor" />
                  </svg>
                </span>
                <div className="m-plugin-body">
                  <h4>Cursor</h4>
                  <p>The same skills in Cursor, installable from GitHub today.</p>
                  <Link to="/docs/guides/coding-agents/#or-the-cursor-plugin" className="m-plugin-link">
                    How to install
                    <ArrowRight className="m-arrow" />
                  </Link>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
      <PixelEdge flip />
    </>
  );
}


/** The way in without an agent: one line, the command, a copy glyph. */
function ManualSetup() {
  return (
    <span className="m-manual">
      or set up manually
      <span className="m-manual-cmd">
        <code>{SETUP}</code>
        <CopyButton text={SETUP} label="Copy the setup command" attr="copy-setup" />
      </span>
    </span>
  );
}


const SHOWCASE_ROWS: [string | number, number][] = [
  ["DATABASE_URL", 9],
  ["STRIPE_SECRET_KEY", 12],
  ["OPENAI_API_KEY", 10],
  [96, 10],
  [72, 8],
  [120, 9],
];

/** The older versions, as the app labels them. */
const HISTORY = ["Yesterday", "8 days ago", "25 days ago", "2 months ago"];

/**
 * The app at full width: the shell with a file open and its version history
 * beside it, over the tinted panel, with the three things the table shows
 * best underneath. The same pieces as the hero's windows, drawn larger.
 */
function Showcase() {
  return (
    <section className="m-section" id="app" aria-labelledby="app-title">
      <div className="m-wrap">
        <Reveal className="m-section-head">
          <div>
            <p className="m-label">The app</p>
            <h2 id="app-title" className="m-h2">
              Every file, every machine,
              <br />
              one place.
            </h2>
            <p className="m-lede">
              Projects and files in the sidebar, yours or your team&apos;s.
              Values decrypt only after you unlock, and every save keeps a
              version.
            </p>
          </div>
          <Link to="/auth" data-attr="cta-get-started" className="m-btn m-btn-soft">
            <LayoutGrid />
            Open the app
          </Link>
        </Reveal>

        <Reveal delay={80}>
          <div className="m-showcase" aria-hidden="true">
            <div className="m-shot m-app m-showcase-shot">
              <div className="m-shot-body">
                <Sidebar />
                <div className="m-app-panel">
                  <AppHead>
                    <FileCrumb />
                  </AppHead>
                  <FileTabs />
                  <FileToolbar />
                  <div className="m-app-split">
                    <KeyTable rows={SHOWCASE_ROWS} />
                    <aside className="m-app-hist">
                      <div className="m-app-hist-head">
                        <History />
                        <b>Version history</b>
                      </div>
                      <ol>
                        <li className="is-current">
                          <span className="m-app-hist-rail">
                            <span className="m-app-hist-dot" />
                            <span className="m-app-hist-line" />
                          </span>
                          <span className="m-app-hist-text">
                            <span className="m-app-hist-when">
                              2 minutes ago
                              <em>Current</em>
                            </span>
                          </span>
                        </li>
                        {HISTORY.map((when, i) => (
                          <li key={when}>
                            <span className="m-app-hist-rail">
                              <span className="m-app-hist-dot" />
                              {i < HISTORY.length - 1 && <span className="m-app-hist-line" />}
                            </span>
                            <span className="m-app-hist-text">
                              <span className="m-app-hist-when">{when}</span>
                            </span>
                            <span className="m-app-hist-actions">
                              <span className="m-app-chip">
                                <GitCompare />
                              </span>
                              <span className="m-app-chip m-app-chip-line">
                                <Import />
                              </span>
                            </span>
                          </li>
                        ))}
                      </ol>
                    </aside>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <ul className="m-features">
            <li>
              <p className="m-label">
                <History />
                Version history
              </p>
              <h3>Every save is a version</h3>
              <p>Compare any two, or load an older one back into the editor.</p>
            </li>
            <li>
              <p className="m-label">
                <GitCompare />
                Compare environments
              </p>
              <h3>Which keys each one sets</h3>
              <p>Development against production, names first, values on request.</p>
            </li>
            <li>
              <p className="m-label">
                <KeyRound />
                Find a key
              </p>
              <h3>One search, every file</h3>
              <p>&#8984;K finds a key across the workspace and the files missing it.</p>
            </li>
            <li>
              <p className="m-label">
                <Users />
                Teams
              </p>
              <h3>Access per environment</h3>
              <p>Developers get staging, admins get production. Keys rotate when someone leaves.</p>
            </li>
            <li>
              <p className="m-label">
                <Send />
                Send a secret
              </p>
              <h3>One link, then gone</h3>
              <p>A value or a whole .env file, for anyone. It opens once, in any browser.</p>
            </li>
            <li>
              <p className="m-label">
                <Lock />
                Passkeys
              </p>
              <h3>One touch to unlock</h3>
              <p>A passkey signs you in and unlocks the vault. The passphrase stays the backup.</p>
            </li>
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

