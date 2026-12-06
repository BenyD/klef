import { showPasskeyNudge } from "../../lib/passkey-nudge.ts";
import { Banner } from "../Banner.tsx";

// A banner's text action: 24px tall so it is a real target, still reads as a link.
const BANNER_ACTION =
  "hover:text-foreground focus-ring inline-flex h-6 cursor-pointer items-center rounded-sm underline underline-offset-4";

/**
 * One banner at a time, most urgent first: people waiting on you, then your
 * recovery key, then the passkey nudge. The recovery banner has no stored
 * dismissal: the real dismiss is saving a key (rotation or the setup
 * checkbox), which clears it across devices.
 */
export function VaultBanner({
  waitingCount,
  workspaceName,
  recoveryConfirmed,
  unlockPasskeys,
  onReviewMembers,
  onOpenSecurity,
}: {
  /** People waiting for an admin's browser; 0 hides the banner. */
  waitingCount: number;
  workspaceName: string | undefined;
  recoveryConfirmed: boolean;
  unlockPasskeys: number;
  onReviewMembers: () => void;
  /** Opens Settings › Security at the given section. */
  onOpenSecurity: (section: "settings-recovery" | "settings-passkeys") => void;
}) {
  if (waitingCount > 0) {
    return (
      <Banner
        variant="info"
        action={
          <button type="button" className={BANNER_ACTION} onClick={onReviewMembers}>
            Review
          </button>
        }
      >
        <span className="font-medium">
          {waitingCount === 1 ? "1 person is" : `${waitingCount} people are`} waiting for access to {workspaceName}.
        </span>
      </Banner>
    );
  }
  if (!recoveryConfirmed) {
    return (
      <Banner
        variant="info"
        action={
          <button
            type="button"
            className={BANNER_ACTION}
            onClick={() => onOpenSecurity("settings-recovery")}
          >
            Get one now
          </button>
        }
      >
        <span className="font-medium">Save your recovery key.</span>
      </Banner>
    );
  }
  if (!showPasskeyNudge({ recoveryConfirmed, unlockPasskeys })) return null;
  return (
    <Banner
      variant="info"
      id="passkey-unlock"
      action={
        <button
          type="button"
          className={BANNER_ACTION}
          onClick={() => onOpenSecurity("settings-passkeys")}
        >
          Add a passkey
        </button>
      }
    >
      <span className="font-medium">Unlock with one touch next time.</span>
      <span className="text-muted-foreground max-sm:hidden"> A passkey unlocks your vault without the passphrase.</span>
    </Banner>
  );
}
