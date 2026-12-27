// The frame every Klef email shares: the ember band, then a white panel with
// a headline, what happened, one ember button, and titled parts below it for
// what comes next. The rules are src/web/styles/DESIGN.md's.
//
// Mail clients ignore custom properties and oklch, so light colours are
// inline hex, and dark ones come from the classes in DARK_CSS, for the
// clients that honour prefers-color-scheme. Both are the values in
// src/web/styles/tokens.css, converted.

import { Fragment, type CSSProperties, type ReactNode } from "react";
import { Body, Button, Column, Container, Head, Heading, Hr, Html, Img, Link, Preview, Row, Section, Text } from "react-email";
import { LEGAL } from "../shared/legal.ts";

const LIGHT = {
  canvas: "#F4F5F6",
  panel: "#FFFFFF",
  line: "#E1E3E6",
  well: "#F1F2F4",
  text: "#17181B",
  muted: "#5D6067",
  ember: "#F88A3D",
  onEmber: "#1E130E",
} as const;

const DARK_CSS = `
:root { color-scheme: light dark; supported-color-schemes: light dark; }
@media (prefers-color-scheme: dark) {
  .k-canvas { background-color: #0B0C0E !important; }
  .k-panel { background-color: #161719 !important; }
  .k-well { background-color: #222326 !important; }
  .k-line { border-color: #2A2C2F !important; }
  .k-text { color: #EFF0F2 !important; }
  .k-muted { color: #9EA2A8 !important; }
}
@media (max-width: 480px) {
  /* A Section's padding lands on its cell, not on the table with the class. */
  .k-outer > tbody > tr > td { padding: 0 0 32px !important; }
  .k-panel > tbody > tr > td { padding: 32px 24px 36px !important; }
  .k-foot > tbody > tr > td { padding: 24px 24px 0 !important; }
  .k-band { border-radius: 0 !important; }
  .k-stack { display: block !important; width: 100% !important; text-align: left !important; }
  .k-links { padding-top: 10px !important; }
}
`;

const font =
  "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const mono = "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

/** The app's scale, one step up in body size because mail is read, not scanned. */
export const TYPE = {
  title: { fontSize: 24, lineHeight: "32px", fontWeight: 600, letterSpacing: "-0.014em" },
  body: { fontSize: 16, lineHeight: "25px" },
  row: { fontSize: 14, lineHeight: "20px" },
  meta: { fontSize: 12, lineHeight: "18px" },
  // Ligatures off: a command has to read back exactly as typed.
  mono: { fontSize: 13, lineHeight: "20px", fontFamily: mono, fontVariantLigatures: "none" },
} satisfies Record<string, CSSProperties>;

const RADIUS = 8;
const WIDTH = 560;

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
  footer,
  children,
}: {
  /** The line inboxes show next to the subject. */
  preview: string;
  origin?: string;
  /** Why this person got this email, in a sentence. */
  footer: string;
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
          <Container style={{ maxWidth: WIDTH, margin: "0 auto" }}>
            <Link href={origin}>
              <Img
                className="k-band"
                src={asset(origin, "band.png")}
                width={WIDTH}
                alt="Klef"
                style={{ width: "100%", height: "auto", borderRadius: "12px 12px 0 0" }}
              />
            </Link>
            <Section className="k-panel" style={{ backgroundColor: LIGHT.panel, borderRadius: "0 0 12px 12px", padding: "40px 40px 44px" }}>
              {children}
            </Section>
            <Section className="k-foot" style={{ padding: "24px 40px 0" }}>
              <Text className="k-muted" style={{ ...meta, margin: "0 0 16px" }}>
                {footer}
              </Text>
              <Hr className="k-line" style={{ border: 0, borderTop: `1px solid ${LIGHT.line}`, margin: "0 0 16px" }} />
              <Row>
                <Column className="k-stack k-muted" style={{ ...meta, verticalAlign: "top" }}>
                  © {new Date().getFullYear()} Klef. All rights reserved.
                </Column>
                <Column className="k-stack k-links" align="right" style={{ ...meta, verticalAlign: "top" }}>
                  {links.map(([label, href], i) => (
                    // The space keeps the links apart in the plain-text version.
                    <Fragment key={label}>
                      {i > 0 && " "}
                      <Link
                        href={href}
                        className="k-text"
                        style={{ ...meta, color: LIGHT.text, fontWeight: 500, textDecoration: "none", marginLeft: i ? 14 : 0 }}
                      >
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
    <Heading as="h1" className="k-text" style={{ ...TYPE.title, color: LIGHT.text, margin: "0 0 12px", padding: 0 }}>
      {children}
    </Heading>
  );
}

/** What happened, in a sentence or two. */
export function Para({ children }: { children: ReactNode }) {
  return (
    <Text className="k-text" style={{ ...TYPE.body, color: LIGHT.text, margin: "0 0 16px" }}>
      {children}
    </Text>
  );
}

/** What matters most in a sentence: a device, an environment. */
export function Strong({ children }: { children: ReactNode }) {
  return (
    <strong className="k-text" style={{ color: LIGHT.text, fontWeight: 600 }}>
      {children}
    </strong>
  );
}

/** The one primary in view. */
export function Action({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section style={{ paddingTop: 8 }}>
      <Button
        href={href}
        style={{
          ...TYPE.row,
          fontWeight: 500,
          backgroundColor: LIGHT.ember,
          color: LIGHT.onEmber,
          borderRadius: RADIUS,
          padding: "12px 20px",
          textDecoration: "none",
          display: "inline-block",
        }}
      >
        {children}
      </Button>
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
        borderRadius: RADIUS,
        padding: "10px 14px",
        margin: "8px 0 0",
      }}
    >
      {children}
    </Text>
  );
}

/** Names of things, such as environments, each on its own quiet fill. */
export function Names({ names }: { names: string[] }) {
  return (
    <Text style={{ ...TYPE.mono, lineHeight: "34px", margin: "0 0 16px" }}>
      {names.map((n, i) => (
        <Fragment key={n}>
          {i > 0 && " "}
          <span
            className="k-well k-text"
            style={{ backgroundColor: LIGHT.well, color: LIGHT.text, borderRadius: 6, padding: "5px 10px", marginRight: 4 }}
          >
            {n}
          </span>
        </Fragment>
      ))}
    </Text>
  );
}

/** A titled part below the button, ruled off from what is above it. */
export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Section style={{ paddingTop: 32 }}>
      <Hr className="k-line" style={{ border: 0, borderTop: `1px solid ${LIGHT.line}`, margin: "0 0 28px" }} />
      <Heading as="h2" className="k-text" style={{ ...TYPE.body, fontWeight: 600, color: LIGHT.text, margin: "0 0 8px" }}>
        {title}
      </Heading>
      {children}
    </Section>
  );
}

/** Numbered steps in a part, each with its command tucked under it. */
export function Steps({ steps }: { steps: { text: ReactNode; command?: string }[] }) {
  return (
    <Section>
      {steps.map((s, i) => (
        <Row key={i} style={{ marginTop: i ? 12 : 0 }}>
          <Column className="k-muted" style={{ ...TYPE.mono, color: LIGHT.muted, lineHeight: "24px", width: 28, verticalAlign: "top" }}>
            {i + 1}
          </Column>
          <Column style={{ verticalAlign: "top" }}>
            <Text className="k-muted" style={{ ...TYPE.row, lineHeight: "24px", color: LIGHT.muted, margin: 0 }}>
              {s.text}
            </Text>
            {s.command && <Command>{s.command}</Command>}
          </Column>
        </Row>
      ))}
    </Section>
  );
}

/** Supporting text, under the button or in a part. */
export function Note({ children }: { children: ReactNode }) {
  return (
    <Text className="k-muted" style={{ ...TYPE.row, lineHeight: "22px", color: LIGHT.muted, margin: 0 }}>
      {children}
    </Text>
  );
}
