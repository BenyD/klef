// The frame every Klef email shares, modelled on the best product mail (the
// Slack confirm email in React Email's demos): the mark, a bold heading,
// readable body text, one highlight box for the thing that matters, and a
// footer of links and fine print. Email clients ignore most CSS, so styles
// are inline and colours are the fixed brand values from
// src/web/styles/tokens.css, not tokens.

import type { CSSProperties, ReactNode } from "react";
import { Body, Button, Column, Container, Head, Heading, Html, Img, Link, Preview, Row, Section, Text } from "react-email";
import { LEGAL } from "../shared/legal.ts";

export const BRAND = {
  ember: "#F4823A",
  ink: "#17181B",
  text: "#1D1C1D",
  muted: "#6B6F78",
  box: "#F5F4F5",
  page: "#FFFFFF",
} as const;

const font =
  "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const mono = "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

/**
 * The whole type scale: four sizes and nothing else, each with its own line
 * height, so every email reads the same. Spacing below runs on 8px steps.
 */
export const TYPE = {
  title: { fontSize: 28, lineHeight: "36px", fontWeight: 700, letterSpacing: "-0.5px" },
  body: { fontSize: 16, lineHeight: "26px" },
  small: { fontSize: 14, lineHeight: "22px" },
  caption: { fontSize: 13, lineHeight: "20px" },
} satisfies Record<string, CSSProperties>;

// The React Email preview server (pnpm email:dev) serves src/emails/static;
// real mail loads the copies klef.sh serves from public/email.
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
  footer: ReactNode;
  children: ReactNode;
}) {
  const caption = { ...TYPE.caption, color: BRAND.muted } as const;
  const footerLink = { ...TYPE.caption, color: BRAND.muted, fontWeight: 500, textDecoration: "none" } as const;
  // Links sit apart on spacing alone, no separator character.
  const gap = "     ";
  return (
    <Html lang="en">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: BRAND.page, margin: "0 auto", fontFamily: font }}>
        <Container style={{ maxWidth: 560, margin: "0 auto", padding: "0 20px" }}>
          <Section style={{ marginTop: 32 }}>
            <Link href={origin}>
              <Img src={asset(origin, "logo.png")} width="40" height="40" alt="Klef" style={{ borderRadius: 9 }} />
            </Link>
          </Section>
          {children}
          <Text style={{ ...TYPE.small, color: BRAND.muted, margin: "32px 0 0" }}>{footer}</Text>
          <Section style={{ borderTop: `1px solid ${BRAND.box}`, marginTop: 32, paddingTop: 32 }}>
            <Link href={origin}>
              <Img src={asset(origin, "wordmark.png")} width="100" height="30" alt="Klef" />
            </Link>
            <Text style={{ ...caption, margin: "16px 0 0" }}>
              The end-to-end encrypted .env vault your coding agent can use but cannot read.
            </Text>
            <Text style={{ ...caption, margin: "16px 0 0" }}>
              <Link href={`${origin}/docs`} style={footerLink}>
                Docs
              </Link>
              {gap}
              <Link href={`${origin}/privacy`} style={footerLink}>
                Privacy
              </Link>
              {gap}
              <Link href={`${origin}/terms`} style={footerLink}>
                Terms
              </Link>
              {gap}
              <Link href={`mailto:${LEGAL.email}`} style={footerLink}>
                Help
              </Link>
            </Text>
            <Text style={{ ...caption, margin: "16px 0 48px" }}>© {new Date().getFullYear()} Klef. All rights reserved.</Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return (
    <Heading as="h1" style={{ ...TYPE.title, color: BRAND.text, margin: "32px 0 16px", padding: 0 }}>
      {children}
    </Heading>
  );
}

export function Para({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return (
    <Text style={{ ...(muted ? TYPE.small : TYPE.body), color: muted ? BRAND.muted : BRAND.text, margin: "0 0 16px" }}>
      {children}
    </Text>
  );
}

export function Action({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section style={{ margin: "8px 0 24px" }}>
      <Button
        href={href}
        style={{
          ...TYPE.body,
          fontWeight: 600,
          backgroundColor: BRAND.ember,
          color: BRAND.ink,
          borderRadius: 6,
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

/**
 * The one thing that matters, in a soft box: an access level, a device, a
 * price. The value reads at body size, set apart by weight, not by size.
 */
export function Fact({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return (
    <Section style={{ backgroundColor: BRAND.box, borderRadius: 6, padding: "16px 20px", margin: "8px 0 24px" }}>
      <Text style={{ ...TYPE.caption, color: BRAND.muted, margin: 0 }}>{label}</Text>
      <Text style={{ ...TYPE.body, fontWeight: 600, color: BRAND.text, margin: 0 }}>{value}</Text>
      {detail && <Text style={{ ...TYPE.caption, color: BRAND.muted, margin: 0 }}>{detail}</Text>}
    </Section>
  );
}

export function Code({ children }: { children: ReactNode }) {
  return (
    <Text
      style={{
        ...TYPE.small,
        fontFamily: mono,
        color: BRAND.text,
        backgroundColor: BRAND.box,
        borderRadius: 6,
        padding: "12px 16px",
        margin: "0 0 16px",
      }}
    >
      {children}
    </Text>
  );
}

/**
 * One numbered step, with its command tucked under it: 8px between the two,
 * 24px before the next step, so each command reads as part of its step.
 */
export function Step({ n, children, command }: { n: number; children: ReactNode; command?: string }) {
  return (
    <Section style={{ margin: "0 0 24px" }}>
      <Row>
        <Column style={{ width: 28, verticalAlign: "top" }}>
          <Text style={{ ...TYPE.body, fontWeight: 600, color: BRAND.ember, margin: 0 }}>{n}</Text>
        </Column>
        <Column style={{ verticalAlign: "top" }}>
          <Text style={{ ...TYPE.body, color: BRAND.text, margin: 0 }}>{children}</Text>
          {command && (
            <Text
              style={{
                ...TYPE.small,
                fontFamily: mono,
                color: BRAND.text,
                backgroundColor: BRAND.box,
                borderRadius: 6,
                padding: "8px 12px",
                margin: "8px 0 0",
              }}
            >
              {command}
            </Text>
          )}
        </Column>
      </Row>
    </Section>
  );
}

export function Divider() {
  return <Section style={{ borderTop: `1px solid ${BRAND.box}`, margin: "8px 0 24px" }} />;
}

/** A plain fallback link under a button, for clients that hide buttons. */
export function Fallback({ href }: { href: string }) {
  return (
    <Text style={{ ...TYPE.caption, color: BRAND.muted, margin: "-8px 0 24px", wordBreak: "break-all" }}>
      Or copy this link{" "}
      <Link href={href} style={{ color: BRAND.muted, textDecoration: "underline" }}>
        {href}
      </Link>
    </Text>
  );
}
