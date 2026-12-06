import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";
import { Check } from "lucide-react";
import { MarketingLayout } from "./MarketingLayout.tsx";
import { CONTACT_TOPICS, TOPIC_LABELS, type ContactTopic } from "../../shared/contact-form.ts";

// /contact: one form for everything (Enterprise, support, security,
// privacy, anything else). It posts to /api/contact, which emails the owner
// with Reply-To set to the sender (src/api/contact.ts). Prerendered: the
// topic from ?topic= is read in an effect, after the first render.

export const CONTACT_EMAIL = "hello@klef.sh";

type Status = { kind: "idle" } | { kind: "sending" } | { kind: "sent"; email: string } | { kind: "error"; message: string };

export function Contact() {
  const { search } = useLocation();
  const [topic, setTopic] = useState<ContactTopic>("support");
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  useEffect(() => {
    const wanted = new URLSearchParams(search).get("topic");
    if (wanted && (CONTACT_TOPICS as readonly string[]).includes(wanted)) setTopic(wanted as ContactTopic);
  }, [search]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const body = Object.fromEntries(["name", "email", "company", "message", "website"].map((k) => [k, String(form.get(k) ?? "")]));
    setStatus({ kind: "sending" });
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, topic }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? `Could not send (${res.status}).`);
      setStatus({ kind: "sent", email: body.email! });
    } catch (err) {
      setStatus({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  return (
    <MarketingLayout>
      <main className="m-main">
        <header className="m-wrap m-page-head">
          <p className="m-label">Contact</p>
          <h1>Talk to the person who builds Klef.</h1>
          <p className="m-lede" style={{ fontSize: 18 }}>
            Enterprise, support, security or anything else. Every message reaches me directly, and I reply
            from my own inbox, usually within a working day.
          </p>
        </header>

        <section className="m-wrap m-contact" aria-label="Contact form">
          {status.kind === "sent" ? (
            <div className="m-contact-done" role="status">
              <p className="m-done-pill">
                <Check aria-hidden="true" />
                Message sent
              </p>
              <h2 className="m-h2">Thank you.</h2>
              <p>{`I will reply to ${status.email}. If it is urgent, you can also write to ${CONTACT_EMAIL}.`}</p>
            </div>
          ) : (
            <form className="m-contact-form" onSubmit={submit}>
              <fieldset className="m-topics">
                <legend>What is this about?</legend>
                {CONTACT_TOPICS.map((t) => (
                  <label key={t} className="m-topic">
                    <input type="radio" name="topic" value={t} checked={topic === t} onChange={() => setTopic(t)} />
                    <span>{TOPIC_LABELS[t]}</span>
                  </label>
                ))}
              </fieldset>
              <div className="m-contact-row">
                <label className="m-field">
                  <span>Name</span>
                  <input className="m-input" name="name" autoComplete="name" required maxLength={120} />
                </label>
                <label className="m-field">
                  <span>Email</span>
                  <input className="m-input" name="email" type="email" autoComplete="email" required maxLength={254} />
                </label>
              </div>
              {topic === "enterprise" && (
                <label className="m-field">
                  <span>Company, and how many people</span>
                  <input className="m-input" name="company" autoComplete="organization" maxLength={160} />
                </label>
              )}
              <label className="m-field">
                <span>Message</span>
                <textarea
                  className="m-input m-textarea"
                  name="message"
                  required
                  minLength={10}
                  maxLength={5000}
                  rows={7}
                  placeholder={
                    topic === "enterprise"
                      ? "Where you want to run Klef, roughly how many people, and anything you need from us."
                      : topic === "security"
                        ? "What you found and how to reproduce it. Please do not include real secrets."
                        : "How can I help?"
                  }
                />
              </label>
              {/* For bots only: people never see or fill this. */}
              <label className="m-honeypot" aria-hidden="true">
                Website
                <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
              <div className="m-contact-actions">
                <button type="submit" className="m-btn m-btn-ink" disabled={status.kind === "sending"}>
                  {status.kind === "sending" ? "Sending..." : "Send message"}
                </button>
                <p>
                  {`Or email ${CONTACT_EMAIL}. Messages are sent to my inbox and not stored; see the `}
                  <Link to="/privacy">privacy policy</Link>.
                </p>
              </div>
              {status.kind === "error" && (
                <p className="m-form-msg" role="alert">
                  {status.message}
                </p>
              )}
            </form>
          )}
        </section>
      </main>
    </MarketingLayout>
  );
}
