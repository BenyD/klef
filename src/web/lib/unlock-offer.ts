// The passkey someone just signed in with, when it could unlock the vault too
// but was never set up to. The unlock screen offers to turn that on
// (UnlockScreen.tsx), so the next sign-in is one touch. Only the credential's
// id, which is public; in memory, so a reload or a sign-out forgets it.

let credentialId: string | null = null;

export function setUnlockOffer(id: string | null): void {
  credentialId = id;
}

export function getUnlockOffer(): string | null {
  return credentialId;
}
