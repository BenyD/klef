// The frame every Klef email shares: the mark, a headline, one line and one
// ember button, centred on a plain page. Small print goes under the button.
// Only the welcome email has more, its three steps, which read from the left.
// The rules are src/web/styles/DESIGN.md's.
//
// Mail clients ignore custom properties and oklch, so light colours are
// inline hex, and dark ones come from the classes in DARK_CSS, for the
// clients that honour prefers-color-scheme. Both are the values in
// src/web/styles/tokens.css, converted.

import { Fragment, type CSSProperties, type ReactNode } from "react";
import { Body, Button, Column, Container, Head, Heading, Html, Img, Link, Preview, Row, Section, Text } from "react-email";
import { LEGAL } from "../shared/legal.ts";

const LIGHT = {
  canvas: "#FFFFFF",
  well: "#F4F5F6",
  text: "#17181B",
  muted: "#5D6067",
  ember: "#F88A3D",
  onEmber: "#1E130E",
} as const;

const DARK_CSS = `
:root { color-scheme: light dark; supported-color-schemes: light dark; }
@media (prefers-color-scheme: dark) {
  .k-canvas { background-color: #121314 !important; }
  .k-well { background-color: #1E1F22 !important; }
  .k-text { color: #EFF0F2 !important; }
  .k-muted { color: #9EA2A8 !important; }
}
@media (max-width: 480px) {
  /* A Section's padding lands on its cell, not on the table with the class. */
  .k-outer > tbody > tr > td { padding: 40px 20px 32px !important; }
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
const WIDTH = 440;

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
  children,
}: {
  /** The line inboxes show next to the subject. */
  preview: string;
  origin?: string;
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
        <Section className="k-canvas k-outer" style={{ backgroundColor: LIGHT.canvas, padding: "64px 24px 48px" }}>
          <Container style={{ maxWidth: WIDTH, margin: "0 auto", textAlign: "center" }}>
            <Link href={origin}>
              <Img src={asset(origin, "mark.png")} width="48" height="48" alt="Klef" style={{ margin: "0 auto 28px" }} />
            </Link>
            {children}
            <Text className="k-muted" style={{ ...meta, margin: "56px 0 0" }}>
              {links.map(([label, href], i) => (
                // The space keeps the links apart in the plain-text version.
                <Fragment key={label}>
                  {i > 0 && " "}
                  <Link href={href} className="k-muted" style={{ ...meta, textDecoration: "none", margin: "0 8px" }}>
                    {label}
                  </Link>
                </Fragment>
              ))}
            </Text>
            <Text className="k-muted" style={{ ...meta, margin: "8px 0 0" }}>
              © {new Date().getFullYear()} Klef. All rights reserved.
            </Text>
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

/** The one line under the headline. */
export function Para({ children }: { children: ReactNode }) {
  return (
    <Text className="k-muted" style={{ ...TYPE.body, color: LIGHT.muted, margin: "0 0 28px" }}>
      {children}
    </Text>
  );
}

/** What matters most in a sentence: a device, an environment. */
export function Strong({ children }: { children: ReactNode }) {
  return (
    <strong className="k-text" style={{ color: LIGHT.text, fontWeight: 500 }}>
      {children}
    </strong>
  );
}

/** The one primary in view. */
export function Action({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section style={{ textAlign: "center" }}>
      <Button
        href={href}
        style={{
          ...TYPE.row,
          fontWeight: 500,
          backgroundColor: LIGHT.ember,
          color: LIGHT.onEmber,
          borderRadius: RADIUS,
          padding: "12px 28px",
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

/** Numbered steps under the button, each with its command tucked under it. */
export function Steps({ steps }: { steps: { text: ReactNode; command?: string }[] }) {
  return (
    <Section style={{ margin: "40px 0 0", textAlign: "left" }}>
      {steps.map((s, i) => (
        <Row key={i} style={{ marginBottom: 16 }}>
          <Column className="k-muted" style={{ ...TYPE.mono, color: LIGHT.muted, lineHeight: "24px", width: 28, verticalAlign: "top" }}>
            {i + 1}
          </Column>
          <Column style={{ verticalAlign: "top" }}>
            <Text className="k-text" style={{ ...TYPE.row, lineHeight: "24px", color: LIGHT.text, margin: 0 }}>
              {s.text}
            </Text>
            {s.command && <Command>{s.command}</Command>}
          </Column>
        </Row>
      ))}
    </Section>
  );
}

/** Small print under the button. */
export function Note({ children }: { children: ReactNode }) {
  return (
    <Text className="k-muted" style={{ ...TYPE.row, color: LIGHT.muted, margin: "24px 0 0" }}>
      {children}
    </Text>
  );
}
