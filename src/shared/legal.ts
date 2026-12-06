// The details the legal pages (Terms, Privacy) need from the person running
// klef.sh. A [BRACKETED] value would be a placeholder still to fill in. One
// place, so a change here reaches every page at once.

export const LEGAL = {
  /** The legal name of whoever operates klef.sh. */
  name: "Beny Dishon K",
  /** Where legal and privacy requests go: Email Routing forwards klef.sh mail to the owner. */
  email: "hello@klef.sh",
  /** Whose laws govern the terms. */
  jurisdiction: "India",
  /** Whose courts hear disputes. */
  courts: "Chennai, Tamil Nadu",
} as const;

/** The date shown on Terms and Privacy. */
export const LEGAL_UPDATED = "December 6, 2026";

/** Whether any placeholder above is still unfilled. */
export function hasPlaceholders(): boolean {
  return Object.values(LEGAL).some((v) => /^\[.*\]$/.test(v));
}
