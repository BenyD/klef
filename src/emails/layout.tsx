// The frame every Klef email shares: the app's own layout, drawn for a mail
// client. A white panel sits on the cool grey canvas, a header strip says
// what the email is about, hairlines separate rows, and there is one ember
// button. What stands for a file or a command is mono, and a value is always
// masked. The rules are src/web/styles/DESIGN.md's; its framed panel owes
// something to Barebone and the Vercel invite in React Email's gallery.
//
// Mail clients ignore custom properties and oklch, so light colours are
// inline hex, and dark ones come from the classes in DARK_CSS, for the
// clients that honour prefers-color-scheme. Both are the values in
// src/web/styles/tokens.css, converted.

import { Fragment, type CSSProperties, type ReactNode } from "react";
import { Body, Button, Column, Container, Head, Heading, Hr, Html, Img, Link, Preview, Row, Section, Text } from "react-email";
import { LEGAL } from "../shared/legal.ts";

const LIGHT = {
  canvas: "#F6F7F8",
  panel: "#FFFFFF",
  well: "#F8F9F9",
  line: "#E1E3E6",
  text: "#17181B",
  muted: "#5D6067",
  key: "#0068A7",
  ember: "#F88A3D",
  onEmber: "#1E130E",
  warning: "#9D6800",
  warningWell: "#FBF6EC",
  warningLine: "#EBDCBD",
} as const;

const DARK_CSS = `
:root { color-scheme: light dark; supported-color-schemes: light dark; }
@media (prefers-color-scheme: dark) {
  .k-canvas { background-color: #0B0C0E !important; }
  .k-panel { background-color: #121314 !important; }
  .k-well { background-color: #1A1B1D !important; }
  .k-panel, .k-well, .k-line { border-color: #2A2C2F !important; }
  .k-text { color: #EFF0F2 !important; }
  .k-muted { color: #9EA2A8 !important; }
  .k-key { color: #77BFF3 !important; }
  .k-warning { background-color: #241E12 !important; border-color: #4A3C1D !important; }
  .k-warning-title { color: #E4B750 !important; }
}
@media (max-width: 480px) {
  /* A Section's padding lands on its cell, not on the table with the class. */
  .k-outer > tbody > tr > td { padding: 16px 12px 32px !important; }
  .k-pad > tbody > tr > td { padding-left: 20px !important; padding-right: 20px !important; }
  .k-stack { display: block !important; width: 100% !important; text-align: left !important; }
  .k-links { padding-top: 8px !important; }
}
`;

const font =
  "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const mono = "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

/** The app's scale, one step up in body size because mail is read, not scanned. */
export const TYPE = {
  title: { fontSize: 20, lineHeight: "28px", fontWeight: 600, letterSpacing: "-0.014em" },
  body: { fontSize: 15, lineHeight: "24px" },
  row: { fontSize: 14, lineHeight: "20px" },
  meta: { fontSize: 12, lineHeight: "18px" },
  // Ligatures off: a command has to read back exactly as typed.
  mono: { fontSize: 13, lineHeight: "20px", fontFamily: mono, fontVariantLigatures: "none" },
} satisfies Record<string, CSSProperties>;

const RADIUS = { panel: 12, control: 8 } as const;
const GUTTER = 32;

// The React Email preview server (pnpm email:dev) serves src/emails/static;
// real mail loads the copy klef.sh serves from public/email.
const previewing = typeof process !== "undefined" && process.env?.NODE_ENV === "development";
const asset = (origin: string, file: string) => (previewing ? `/static/${file}` : `${origin}/email/${file}`);

/** Where links and images point; klef.sh unless a test or preview says otherwise. */
export interface EmailBase {
  origin?: string;
}

export function EmailLayout({
  preview,
  origin = "https://klef.sh",
  context,
  footer,
  children,
}: {
  /** The line inboxes show next to the subject. */
  preview: string;
  origin?: string;
  /** What this is about, in the header strip: a workspace's name, or "Security". */
  context: string;
  /** Why this person got this email, in a sentence. */
  footer: ReactNode;
  children: ReactNode;
}) {
  const meta = { ...TYPE.meta, color: LIGHT.muted } as const;
  const links = [
    ["Docs", `${origin}/docs`],
    ["Privacy", `${origin}/privacy`],
    ["Terms", `${origin}/terms`],
    ["Help", `mailto:${LEGAL.email}`],
  ] as const;
  return (
    <Html lang="en">
      <Head>
        <meta name="color-scheme" content="light dark" />
        <meta name="supported-color-schemes" content="light dark" />
        <style dangerouslySetInnerHTML={{ __html: DARK_CSS }} />
      </Head>
      <Preview>{preview}</Preview>
      <Body className="k-canvas" style={{ backgroundColor: LIGHT.canvas, margin: 0, padding: 0, fontFamily: font }}>
        <Section className="k-canvas k-outer" style={{ backgroundColor: LIGHT.canvas, padding: "40px 16px 48px" }}>
          <Container
            className="k-panel"
            style={{
              maxWidth: 560,
              margin: "0 auto",
              backgroundColor: LIGHT.panel,
              border: `1px solid ${LIGHT.line}`,
              borderRadius: RADIUS.panel,
              borderCollapse: "separate",
              overflow: "hidden",
            }}
          >
            <Section className="k-line k-pad" style={{ padding: `14px ${GUTTER}px`, borderBottom: `1px solid ${LIGHT.line}` }}>
              <Row>
                <Column style={{ width: 32 }}>
                  <Img src={asset(origin, "logo.png")} width="24" height="24" alt="" style={{ borderRadius: 6 }} />
                </Column>
                <Column>
                  <Link href={origin} className="k-text" style={{ ...TYPE.row, fontWeight: 600, color: LIGHT.text, textDecoration: "none" }}>
                    Klef
                  </Link>
                </Column>
                <Column align="right" className="k-muted" style={{ ...TYPE.meta, color: LIGHT.muted }}>
                  {context}
                </Column>
              </Row>
            </Section>
            <Section className="k-pad" style={{ padding: `32px ${GUTTER}px` }}>{children}</Section>
          </Container>
          <Container style={{ maxWidth: 560, margin: "0 auto" }}>
            <Section className="k-pad" style={{ padding: `24px ${GUTTER}px 0` }}>
              <Text className="k-muted" style={{ ...meta, margin: 0 }}>
                {footer}
              </Text>
              <Hr className="k-line" style={{ borderColor: LIGHT.line, margin: "16px 0" }} />
              <Row>
                <Column className="k-stack k-muted" style={meta}>
                  © {new Date().getFullYear()} Klef. All rights reserved.
                </Column>
                <Column className="k-stack k-links" align="right" style={meta}>
                  {links.map(([label, href], i) => (
                    // The space keeps the links apart in the plain-text version.
                    <Fragment key={label}>
                      {i > 0 && " "}
                      <Link href={href} className="k-muted" style={{ ...meta, textDecoration: "none", marginLeft: i ? 12 : 0 }}>
                        {label}
                      </Link>
                    </Fragment>
                  ))}
                </Column>
              </Row>
            </Section>
          </Container>
        </Section>
      </Body>
    </Html>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return (
    <Heading as="h1" className="k-text" style={{ ...TYPE.title, color: LIGHT.text, margin: "0 0 8px", padding: 0 }}>
      {children}
    </Heading>
  );
}

/** Body copy; `muted` is the small print under the action. */
export function Para({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return (
    <Text
      className={muted ? "k-muted" : "k-text"}
      style={{ ...(muted ? TYPE.row : TYPE.body), color: muted ? LIGHT.muted : LIGHT.text, margin: "0 0 24px" }}
    >
      {children}
    </Text>
  );
}

/** The one primary in view. */
export function Action({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section style={{ margin: "0 0 24px" }}>
      <Button
        href={href}
        style={{
          ...TYPE.row,
          fontWeight: 500,
          backgroundColor: LIGHT.ember,
          color: LIGHT.onEmber,
          borderRadius: RADIUS.control,
          padding: "10px 16px",
          textDecoration: "none",
          display: "inline-block",
        }}
      >
        {children}
      </Button>
    </Section>
  );
}

const boxed: CSSProperties = {
  border: `1px solid ${LIGHT.line}`,
  borderRadius: RADIUS.control,
  borderCollapse: "separate",
  overflow: "hidden",
  margin: "0 0 24px",
};

export interface Detail {
  label: string;
  value: ReactNode;
  /** A second, quieter line under the value. */
  note?: ReactNode;
  /** For what is typed or named by a machine: a device, an environment. */
  mono?: boolean;
}

/** The facts, as the app's settings rows: a label, its value, a hairline between. */
export function Details({ rows }: { rows: Detail[] }) {
  return (
    <Section className="k-line" style={boxed}>
      {rows.map((r, i) => (
        <Section key={r.label} className="k-line" style={{ padding: "10px 16px", ...(i ? { borderTop: `1px solid ${LIGHT.line}` } : {}) }}>
          <Row>
            <Column className="k-muted" style={{ ...TYPE.row, color: LIGHT.muted, width: 104, verticalAlign: "top" }}>
              {r.label}
            </Column>
            <Column style={{ verticalAlign: "top" }}>
              <Text className="k-text" style={{ ...TYPE.row, ...(r.mono ? TYPE.mono : { fontWeight: 500 }), color: LIGHT.text, margin: 0, overflowWrap: "break-word" }}>
                {r.value}
              </Text>
              {r.note && (
                <Text className="k-muted" style={{ ...TYPE.meta, color: LIGHT.muted, margin: "2px 0 0" }}>
                  {r.note}
                </Text>
              )}
            </Column>
          </Row>
        </Section>
      ))}
    </Section>
  );
}

/** Something at risk to read first, on the warning tint; the text stays plain. */
export function Callout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Section
      className="k-warning"
      style={{ ...boxed, backgroundColor: LIGHT.warningWell, borderColor: LIGHT.warningLine, padding: "12px 16px" }}
    >
      <Text className="k-warning-title" style={{ ...TYPE.row, fontWeight: 500, color: LIGHT.warning, margin: 0 }}>
        {title}
      </Text>
      <Text className="k-text" style={{ ...TYPE.row, color: LIGHT.text, margin: "2px 0 0" }}>
        {children}
      </Text>
    </Section>
  );
}

/** A command to run, on the quiet fill. */
export function Command({ children }: { children: string }) {
  return (
    <Text
      className="k-well k-text"
      style={{
        ...TYPE.mono,
        color: LIGHT.text,
        backgroundColor: LIGHT.well,
        border: `1px solid ${LIGHT.line}`,
        borderRadius: RADIUS.control,
        padding: "8px 12px",
        margin: "8px 0 0",
      }}
    >
      {children}
    </Text>
  );
}

/** Numbered steps, each with its command tucked under it. */
export function Steps({ steps }: { steps: { text: ReactNode; command?: string }[] }) {
  return (
    <Section style={{ margin: "0 0 8px" }}>
      {steps.map((s, i) => (
        <Row key={i} style={{ marginBottom: 16 }}>
          <Column className="k-muted" style={{ ...TYPE.mono, color: LIGHT.muted, lineHeight: "24px", width: 28, verticalAlign: "top" }}>
            {i + 1}
          </Column>
          <Column style={{ verticalAlign: "top" }}>
            <Text className="k-text" style={{ ...TYPE.body, color: LIGHT.text, margin: 0 }}>
              {s.text}
            </Text>
            {s.command && <Command>{s.command}</Command>}
          </Column>
        </Row>
      ))}
    </Section>
  );
}

/**
 * An env file as Klef's servers have it: names in the clear, values masked.
 * A picture of the product, so the plain-text version leaves it out.
 */
export function MaskedFile({ name, keys }: { name: string; keys: string[] }) {
  return (
    <Section className="k-line" style={boxed} data-skip-in-text="true">
      <Section className="k-well" style={{ backgroundColor: LIGHT.well, padding: "8px 16px" }}>
        <Row>
          <Column className="k-text" style={{ ...TYPE.mono, color: LIGHT.text }}>
            {name}
          </Column>
          <Column align="right" className="k-muted" style={{ ...TYPE.meta, color: LIGHT.muted }}>
            Encrypted
          </Column>
        </Row>
      </Section>
      <Section className="k-line" style={{ borderTop: `1px solid ${LIGHT.line}`, padding: "10px 16px" }}>
        {keys.map((k, i) => (
          <Text key={k} style={{ ...TYPE.mono, lineHeight: "24px", margin: 0, whiteSpace: "nowrap" }}>
            <span className="k-key" style={{ color: LIGHT.key }}>
              {k}
            </span>
            <span className="k-muted" style={{ color: LIGHT.muted }}>
              ={"•".repeat(8 + ((i * 3) % 5))}
            </span>
          </Text>
        ))}
      </Section>
    </Section>
  );
}

/** A plain fallback link under a button, for clients that hide buttons. */
export function Fallback({ href }: { href: string }) {
  return (
    <Text className="k-muted" style={{ ...TYPE.meta, color: LIGHT.muted, margin: "-8px 0 24px", wordBreak: "break-all" }}>
      Or open this link{" "}
      <Link href={href} className="k-muted" style={{ color: LIGHT.muted, textDecoration: "underline" }}>
        {href}
      </Link>
    </Text>
  );
}

/** The last line in the panel: no space under it but the panel's own. */
export function Note({ children }: { children: ReactNode }) {
  return (
    <Text className="k-muted" style={{ ...TYPE.row, color: LIGHT.muted, margin: 0 }}>
      {children}
    </Text>
  );
}
