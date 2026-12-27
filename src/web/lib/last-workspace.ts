// The workspace used last on this device, which /app and signing in return
// to. Only its id, so it can outlive a sign-out: another account does not
// have that workspace, and gets its own first one instead.

const KEY = "klef:last-workspace";

export function getLastWorkspace(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setLastWorkspace(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Without storage, /app opens the first workspace.
  }
}
