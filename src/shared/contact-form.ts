// The contact form's message, as a raw MIME email for Cloudflare's send_email
// binding (src/api/contact.ts), and the topics the /contact page offers. Pure,
// so its checks and encoding are tested on their own.
//
// It goes from a klef.sh address to the owner, with Reply-To set to the
// person who wrote, so answering is just replying. The body and subject are
// base64 and RFC 2047 encoded: anything a visitor types, including non-ASCII
// and line breaks, can never break out of a header.

export const CONTACT_TOPICS = ["enterprise", "support", "security", "privacy", "other"] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];

export const TOPIC_LABELS: Record<ContactTopic, string> = {
  enterprise: "Enterprise",
  support: "Support",
  security: "Security",
  privacy: "Privacy",
  other: "Something else",
};

export interface ContactFields {
  name: string;
  email: string;
  topic: ContactTopic;
  company: string;
  message: string;
}

const FIELD_LIMITS = { name: 120, email: 254, company: 160, message: 5000 } as const;

/** The fields from a form submission, checked, or the reason they cannot be sent. */
export function readContact(body: unknown): ContactFields | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof b[key] === "string" ? (b[key] as string).trim() : "");
  const fields = {
    name: text("name"),
    email: text("email"),
    topic: text("topic") as ContactTopic,
    company: text("company"),
    message: text("message"),
  };
  if (!fields.name) return { error: "Add your name." };
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(fields.email)) return { error: "That email address does not look right." };
  if (!CONTACT_TOPICS.includes(fields.topic)) return { error: "Choose what this is about." };
  if (fields.message.length < 10) return { error: "Write a little more, so we can help." };
  for (const [key, max] of Object.entries(FIELD_LIMITS)) {
    if (fields[key as keyof typeof FIELD_LIMITS].length > max) return { error: `That ${key} is too long.` };
  }
  return fields;
}

/** An RFC 2047 encoded header value: safe for any text, including line breaks. */
function encodeHeader(text: string): string {
  return `=?UTF-8?B?${base64(text.replace(/[\r\n]+/g, " "))}?=`;
}

function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** The raw email for one submission. */
export function contactEmail(
  fields: ContactFields,
  opts: { from: string; to: string; id: string; date: Date },
): string {
  const topic = TOPIC_LABELS[fields.topic];
  const body = [
    `${topic} message from the klef.sh contact form.`,
    "",
    `Name: ${fields.name}`,
    `Email: ${fields.email}`,
    ...(fields.company ? [`Company: ${fields.company}`] : []),
    "",
    fields.message,
    "",
  ].join("\n");
  const encoded = base64(body).replace(/.{1,76}/g, "$&\r\n");
  return [
    `From: ${encodeHeader("Klef contact form")} <${opts.from}>`,
    `To: <${opts.to}>`,
    `Reply-To: ${encodeHeader(fields.name)} <${fields.email}>`,
    `Subject: ${encodeHeader(`[Klef ${topic}] ${fields.name}`)}`,
    `Message-ID: <${opts.id}@klef.sh>`,
    `Date: ${opts.date.toUTCString()}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    encoded,
  ].join("\r\n");
}
