import { signOut } from "../auth.ts";
import { clearDek } from "../dek-store.ts";

let leaving = false;

/**
 * True from the moment a sign-out starts. The app is still on screen until
 * the landing page loads, and must not answer its session ending by sending
 * the person to sign in again (AppArea in App.tsx).
 */
export function isSigningOut(): boolean {
  return leaving;
}

/**
 * Forget the vault key, end the session and load the landing page. A full
 * load, not a route change: it also drops everything held in memory.
 */
export async function signOutToHome(): Promise<void> {
  leaving = true;
  try {
    await clearDek();
    await signOut();
    window.location.assign("/");
  } catch (e) {
    leaving = false;
    throw e;
  }
}
