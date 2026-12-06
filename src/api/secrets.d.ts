// Secrets delivered via `.dev.vars` locally and `wrangler secret` in production.
// These are NOT in wrangler.jsonc, so `wrangler types` doesn't know about them —
// declare them here so the Worker's `Env` is fully typed.
//
// Also augment `Cloudflare.Env` (what `cloudflare:test` types `env` as). Wrangler
// may already list some of these on `__BaseEnv_Env`; GitHub was added later and
// must stay here until the next `pnpm cf-typegen` picks it up.
declare global {
  interface Env {
    BETTER_AUTH_SECRET: string;
    BETTER_AUTH_URL: string;
    GOOGLE_CLIENT_ID: string;
    GOOGLE_CLIENT_SECRET: string;
    GITHUB_CLIENT_ID: string;
    GITHUB_CLIENT_SECRET: string;
    // "true" on a self-hosted server (src/api/self-hosted.ts).
    KLEF_SELF_HOSTED?: string;
    // Who may sign up on a self-hosted server (src/api/self-host-accounts.ts):
    // "open" lets anyone in; otherwise it is invite-only, plus any address on
    // a domain in KLEF_SIGNUP_DOMAINS ("acme.com,acme.io").
    KLEF_SIGNUP?: string;
    KLEF_SIGNUP_DOMAINS?: string;
    // The contact form, on klef.sh only (src/api/contact.ts).
    CONTACT_MAIL?: SendEmail;
    CONTACT_TO?: string;
    CONTACT_LIMIT?: RateLimit;
    // Opening a one-time send, per client address (src/api/sends.ts).
    SEND_OPEN_LIMITER?: RateLimit;
    // Product email through Resend (src/api/mail.ts). Without a key nothing
    // is sent, and every flow still works.
    RESEND_API_KEY?: string;
    /** The From line, e.g. "Klef <notifications@klef.sh>". */
    MAIL_FROM?: string;
  }
  namespace Cloudflare {
    interface Env {
      RESEND_API_KEY?: string;
      GITHUB_CLIENT_ID: string;
      GITHUB_CLIENT_SECRET: string;
    }
  }
}

export {};
