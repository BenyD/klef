// When the app suggests a passkey for unlocking: the vault has none, this
// browser can make one, and the recovery-key nudge is not already showing
// (one nudge at a time). Dismissing it is the Banner's own, per browser.

export function showPasskeyNudge(p: {
  recoveryConfirmed: boolean;
  unlockPasskeys: number;
  supported?: boolean;
}): boolean {
  const supported =
    p.supported ?? (typeof window !== "undefined" && typeof window.PublicKeyCredential === "function");
  return p.recoveryConfirmed && p.unlockPasskeys === 0 && supported;
}
