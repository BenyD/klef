import { getMyKey } from "../../team-api.ts";
import { formatFingerprint } from "../../../shared/user-key.ts";
import { useEffect, useState, type FormEvent } from "react";
import {
  Fingerprint,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { authClient } from "../../auth.ts";
import { isPasskeyCancel } from "../../lib/passkey-cancel.ts";
import { isStaleSession, staleSessionToast } from "../../lib/stale-session.ts";
import { PasskeyPrfError } from "../../lib/passkey-prf.ts";
import { LastUnlockMethodError, VaultWriteError } from "../../vault-api.ts";
import { isLastUnlockPasskey, LAST_UNLOCK_METHOD_MESSAGE } from "../../lib/unlock-methods.ts";
import { useVault, WrongPassphraseError } from "../../vault-context.ts";
import {
  AUTO_LOCK_OPTIONS,
  setAutoLockMinutes,
  useAutoLockMinutes,
} from "../../lib/auto-lock.ts";
import { passkeyLabel } from "../../../shared/passkey-provider.ts";
import { RecoveryKeyPanel } from "../RecoveryKeyPanel.tsx";
import {
  SettingRowsSkeleton,
  SettingRow,
  SettingsSection,
} from "../settings-layout.tsx";
import { StrengthMeter } from "../StrengthMeter.tsx";
import { Button } from "../ui/button.tsx";
import { IconButton } from "../ui/icon-button.tsx";
import { Callout } from "../ui/callout.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { Input } from "../ui/input.tsx";
import { Label } from "../ui/label.tsx";
import { Switch } from "../ui/switch.tsx";
import { PasswordInput } from "../ui/password-input.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select.tsx";

// Login passkeys (the auth gate, not the vault): list, add, rename, remove.
// The list refetches automatically; the passkey client pokes its atom after
// every register/update/delete round-trip.
export function PasskeysSection() {
  const { data: passkeys, isPending, refetch } = authClient.useListPasskeys();
  const [adding, setAdding] = useState(false);
  // A passkey just added goes straight on to unlocking the vault too, unless
  // the person skips it: one passkey for both is what most people want.
  const [offerUnlockFor, setOfferUnlockFor] = useState<string | null>(null);

  // The list atom caches for the app's lifetime and only auto-refreshes on
  // the auth client's own passkey calls. Passkeys created elsewhere (the
  // signup flow, another tab) would never appear, so refresh on every show.
  useEffect(() => {
    refetch();
  }, [refetch]);

  async function add() {
    setAdding(true);
    const res = await authClient.passkey.addPasskey();
    setAdding(false);
    if (res?.error) {
      if (isStaleSession(res.error)) {
        staleSessionToast("Adding a passkey");
      } else if (!isPasskeyCancel(res.error)) {
        toast.error(res.error.message ?? "Couldn't add passkey");
      }
      return;
    }
    if (res?.data?.id) setOfferUnlockFor(res.data.id);
    else toast.success("Passkey added");
  }

  return (
    <SettingsSection
      id="settings-passkeys"
      title="Passkeys"
      description="Sign in with Face ID, Touch ID or a security key."
      action={
        // While there are none, the empty row offers it instead.
        passkeys?.length ? (
          <Button variant="outline" size="sm" onClick={add} loading={adding}>
            <Plus />
            {adding ? "Waiting for your device..." : "Add passkey"}
          </Button>
        ) : undefined
      }
    >
      {isPending ? (
        <SettingRowsSkeleton stack label="Loading passkeys" rows={1} />
      ) : passkeys?.length ? (
        passkeys.map((pk) => (
          <PasskeyRow
            key={pk.id}
            passkey={pk}
            offerUnlock={pk.id === offerUnlockFor}
            onOfferDone={() => setOfferUnlockFor(null)}
          />
        ))
      ) : (
        <SettingRow
          leading={
            <div className="bg-muted text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-md">
              <Fingerprint className="size-4" />
            </div>
          }
          label="No passkeys yet"
          hint="Add one to sign in without Google or GitHub."
          control={
            <Button variant="outline" size="sm" onClick={add} loading={adding}>
              <Plus />
              {adding ? "Waiting for your device..." : "Add passkey"}
            </Button>
          }
        />
      )}
    </SettingsSection>
  );
}

function PasskeyRow({
  passkey,
  offerUnlock = false,
  onOfferDone,
}: {
  /** Just added: ask straight away for the passphrase that lets it unlock. */
  offerUnlock?: boolean;
  onOfferDone?: () => void;
  passkey: {
    id: string;
    name?: string;
    createdAt?: Date;
    backedUp: boolean;
    aaguid?: string | null;
    credentialID: string;
  };
}) {
  // Vault unlock via passkey (WebAuthn PRF), distinct from the sign-in role
  // above: enabling wraps the DEK under a secret only this passkey can
  // re-derive, so each one is enabled individually and needs the passphrase
  // once (the live DEK is non-extractable, so a re-wrap can't reuse it).
  const { passkeyWraps, enrollPasskey, removePasskeyUnlock, hasPassphrase } = useVault();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(passkey.name ?? "");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [enabling, setEnabling] = useState(offerUnlock);
  const [passphrase, setPassphrase] = useState("");
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const unlockEnabled = passkeyWraps.some((w) => w.passkeyId === passkey.id);
  // With no passphrase, the only unlock passkey can't go (unlock-methods.ts).
  const lastUnlock = isLastUnlockPasskey({ passkeyId: passkey.id, passkeyWraps, hasPassphrase });

  const added = passkey.createdAt
    ? new Date(passkey.createdAt).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : null;

  async function rename(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    const res = await authClient.passkey.updatePasskey({
      id: passkey.id,
      name: trimmed,
    });
    setBusy(false);
    if (res.error) {
      toast.error(res.error.message ?? "Couldn't rename passkey");
      return;
    }
    setEditing(false);
    toast.success("Passkey renamed");
  }

  async function remove() {
    if (lastUnlock) {
      toast.error(LAST_UNLOCK_METHOD_MESSAGE);
      return;
    }
    setBusy(true);
    const res = await authClient.passkey.deletePasskey({ id: passkey.id });
    setBusy(false);
    if (res.error) {
      toast.error(res.error.message ?? "Couldn't remove passkey");
      return;
    }
    toast.success("Passkey removed");
  }

  function startEnableUnlock() {
    setEnabling(true);
    setPassphrase("");
    setUnlockError(null);
  }

  async function enableUnlock(e: FormEvent) {
    e.preventDefault();
    if (hasPassphrase && !passphrase) return;
    setBusy(true);
    setUnlockError(null);
    try {
      // No passphrase: a passkey that already unlocks proves access.
      await enrollPasskey(hasPassphrase ? passphrase : null, {
        id: passkey.id,
        credentialId: passkey.credentialID,
      });
      setEnabling(false);
      setPassphrase("");
      onOfferDone?.();
      toast.success(
        offerUnlock
          ? "Passkey added. It signs you in and unlocks your vault"
          : "This passkey can now unlock your vault",
      );
    } catch (err) {
      if (err instanceof WrongPassphraseError) {
        setUnlockError("That passphrase didn't work.");
      } else if (err instanceof PasskeyPrfError) {
        if (err.code !== "cancelled") setUnlockError(err.message);
      } else if (err instanceof VaultWriteError) {
        setUnlockError("Couldn't save. Check your connection and try again.");
      } else {
        console.error("Passkey enrollment failed:", err);
        setUnlockError("Couldn't enable passkey unlock. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function disableUnlock() {
    if (lastUnlock) {
      toast.error(LAST_UNLOCK_METHOD_MESSAGE);
      return;
    }
    try {
      await removePasskeyUnlock(passkey.id);
      toast.success("Passkey unlock turned off");
    } catch (err) {
      toast.error(err instanceof LastUnlockMethodError ? err.message : "Couldn't turn off passkey unlock");
    }
  }

  const label = passkeyLabel(passkey.name, passkey.aaguid);
  const leading = (
        <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-md">
          <Fingerprint className="text-muted-foreground size-4" />
        </span>
  );

  if (enabling) {
    return (
      <SettingRow
        leading={leading}
        label={label}
        hint={
          offerUnlock
            ? hasPassphrase
              ? "Passkey added. Type your passphrase once and it unlocks your vault too"
              : "Passkey added. Confirm with a passkey that already unlocks, and it unlocks your vault too"
            : "Turn on unlocking with this passkey"
        }
      >
        <form onSubmit={enableUnlock} className="flex flex-col gap-3">
          {hasPassphrase ? (
            <div className="grid gap-2">
              <Label htmlFor={`passkey-unlock-${passkey.id}`}>
                Vault passphrase
              </Label>
              <p className="text-muted-foreground text-xs">
                Your unlock passphrase, not your account password.
              </p>
              <PasswordInput
                id={`passkey-unlock-${passkey.id}`}
                autoComplete="current-password"
                aria-invalid={!!unlockError}
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                autoFocus
              />
              {unlockError && (
                <p className="text-destructive text-sm">{unlockError}</p>
              )}
            </div>
          ) : (
            <div className="grid gap-2">
              <p className="text-muted-foreground text-xs">
                First touch a passkey that already unlocks your vault, then this one.
              </p>
              {unlockError && (
                <p className="text-destructive text-sm">{unlockError}</p>
              )}
            </div>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" loading={busy} disabled={hasPassphrase && !passphrase}>
              {busy ? "Waiting for your passkey..." : "Confirm and turn on"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setEnabling(false);
                onOfferDone?.();
              }}
            >
              {offerUnlock ? "Skip" : "Cancel"}
            </Button>
          </div>
        </form>
      </SettingRow>
    );
  }

  if (editing) {
    return (
      <SettingRow leading={leading} label="Rename passkey">
        <form onSubmit={rename} className="flex items-center gap-2">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            aria-label="Passkey name"
            className="h-8"
          />
          <Button type="submit" size="sm" loading={busy} disabled={!name.trim()}>
            Save
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setEditing(false);
              setName(passkey.name ?? "");
            }}
          >
            Cancel
          </Button>
        </form>
      </SettingRow>
    );
  }

  if (confirming) {
    return (
      <SettingRow
        leading={leading}
        stack
        label={`Remove ${label}?`}
        hint={
          lastUnlock
            ? LAST_UNLOCK_METHOD_MESSAGE
            : "You won't be able to sign in or unlock with it again."
        }
        control={
          <>
            <Button
              size="sm"
              variant="destructive"
              onClick={remove}
              loading={busy}
              disabled={lastUnlock}
            >
              Remove
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </>
        }
      />
    );
  }

  return (
    <SettingRow
      stack
      leading={leading}
      label={label}
      hint={`${added ? `Added ${added}` : "Added"}, ${
        passkey.backedUp ? "synced" : "this device only"
      }`}
      control={
        <div className="flex w-full items-center justify-between gap-2">
          <label className="text-muted-foreground flex items-center gap-2 text-xs">
            Unlocks vault
            <Switch
              size="sm"
              checked={unlockEnabled}
              disabled={busy}
              aria-label={`Unlock your vault with ${label}`}
              onCheckedChange={(checked) => {
                if (checked) startEnableUnlock();
                else void disableUnlock();
              }}
            />
          </label>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <IconButton
                  label={`Actions for ${label}`}
                  className="text-muted-foreground"
                >
                  <MoreHorizontal />
                </IconButton>
              }
            />
            <DropdownMenuContent align="end" className="min-w-40">
              <DropdownMenuItem onClick={() => setEditing(true)}>
                <Pencil />
                Rename
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={() => setConfirming(true)}
              >
                <Trash2 />
                Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      }
    />
  );
}

// The unlock side of security: the passphrase, how long the vault stays
// open, and the recovery key behind both. All about the vault, not the
// account sign-in above them.
export function VaultSection({ email }: { email: string }) {
  return (
    <SettingsSection title="Vault">
      <PassphraseRow />
      <AutoLockRow />
      <RecoveryRow email={email} />
      <SharingKeyRow />
    </SettingsSection>
  );
}

// The fingerprint teammates compare before an admin gives you access
// (docs: Teams). Shown only once a sharing key exists; it is made the first
// time a team needs one.
function SharingKeyRow() {
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    getMyKey()
      .then(({ key }) => !cancelled && setFingerprint(key?.fingerprint ?? null))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  if (!fingerprint) return null;
  return (
    <SettingRow
      stack
      label="Sharing key"
      hint="Read this to an admin to verify it's you."
      control={<span className="font-mono text-sm tabular-nums">{formatFingerprint(fingerprint)}</span>}
    />
  );
}

function AutoLockRow() {
  const minutes = useAutoLockMinutes();
  const current = AUTO_LOCK_OPTIONS.find((o) => o.minutes === minutes);
  return (
    <SettingRow
      label="Auto-lock"
      // Lock-now lives in the account menu and on the sidebar's lock button,
      // each with its shortcut, so the hint stays one line.
      hint="Locks when idle, and between visits on this device."
      htmlFor="settings-auto-lock"
      control={
        <Select
          value={String(minutes)}
          onValueChange={(v) => setAutoLockMinutes(Number(v))}
        >
          <SelectTrigger id="settings-auto-lock" size="sm" className="w-44">
            <SelectValue>{current?.label ?? "After 8 hours"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {AUTO_LOCK_OPTIONS.map((option) => (
              <SelectItem key={option.minutes} value={String(option.minutes)}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    />
  );
}

// Change the vault passphrase (the unlock gate, not the account password).
// Only the DEK wrapping is redone; blobs and the recovery key are untouched.
// A vault set up with a passkey has none, and offers to add one instead.
function PassphraseRow() {
  const { hasPassphrase } = useVault();
  return hasPassphrase ? <ChangePassphraseRow /> : <AddPassphraseRow />;
}

// The passphrase is optional for a passkey-first vault: worth adding for
// places a passkey and a browser approval can't reach. A passkey touch
// proves access (it recovers the key the new passphrase wraps).
function AddPassphraseRow() {
  const { addPassphrase } = useVault();
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setOpen(false);
    setNext("");
    setConfirm("");
    setError(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (next.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (next !== confirm) {
      setError("Passphrases don't match.");
      return;
    }
    setBusy(true);
    try {
      await addPassphrase(next);
      toast.success("Passphrase added");
      close();
    } catch (err) {
      if (err instanceof PasskeyPrfError) {
        if (err.code !== "cancelled") setError(err.message);
      } else if (err instanceof VaultWriteError) {
        setError("Couldn't save. Check your connection and try again.");
      } else {
        setError("That passkey couldn't unlock your vault.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingRow
      label="Vault passphrase"
      hint="For unlocking where a passkey can't reach, like a headless server or CI."
      control={
        !open && (
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            <Plus />
            Add a passphrase
          </Button>
        )
      }
    >
      {open && (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid gap-2">
            <Label htmlFor="settings-passphrase-add" required>
              Passphrase
            </Label>
            <PasswordInput
              id="settings-passphrase-add"
              aria-required="true"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              autoFocus
            />
            <StrengthMeter value={next} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="settings-passphrase-add-confirm" required>
              Confirm passphrase
            </Label>
            <PasswordInput
              id="settings-passphrase-add-confirm"
              aria-required="true"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
            {error && <p className="text-destructive text-sm">{error}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={close}
            >
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={!next || !confirm}>
              {busy ? "Waiting for your passkey..." : "Confirm with passkey"}
            </Button>
          </div>
        </form>
      )}
    </SettingRow>
  );
}

function ChangePassphraseRow() {
  const { changePassphrase, lock } = useVault();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  function close() {
    setOpen(false);
    setCurrent("");
    setNext("");
    setConfirm("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next.length < 8) {
      toast.error("Use at least 8 characters.");
      return;
    }
    if (next !== confirm) {
      toast.error("Passphrases don't match.");
      return;
    }
    setBusy(true);
    try {
      await changePassphrase(current, next);
      toast.success("Passphrase changed");
      close();
    } catch {
      toast.error("That passphrase didn't work.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingRow
      label="Vault passphrase"
      hint="Unlocks your vault. Your recovery key keeps working after a change."
      control={
        !open && (
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            <Pencil />
            Change
          </Button>
        )
      }
    >
      {open && (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid gap-2">
            <Label htmlFor="settings-passphrase-current" required>
              Current passphrase
            </Label>
            <PasswordInput
              id="settings-passphrase-current"
              aria-required="true"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoFocus
            />
            {/* The recovery reset lives on the unlock screen; locking is how
                you get there while signed in. */}
            <p className="text-muted-foreground text-sm">
              Forgot it?{" "}
              <button
                type="button"
                onClick={lock}
                className="text-foreground focus-ring rounded-sm underline underline-offset-2"
              >
                Lock your vault
              </button>{" "}
              and reset it with your recovery key.
            </p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="settings-passphrase-new" required>
              New passphrase
            </Label>
            <PasswordInput
              id="settings-passphrase-new"
              aria-required="true"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
            <StrengthMeter value={next} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="settings-passphrase-confirm" required>
              Confirm new passphrase
            </Label>
            <PasswordInput
              id="settings-passphrase-confirm"
              aria-required="true"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={close}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              loading={busy}
              disabled={!current || !next || !confirm}
            >
              {busy ? "Changing..." : "Change passphrase"}
            </Button>
          </div>
        </form>
      )}
    </SettingRow>
  );
}

function RecoveryRow({ email }: { email: string }) {
  // With no passphrase, a passkey touch proves access instead.
  const { rotateRecovery, hasPassphrase } = useVault();
  const [open, setOpen] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (hasPassphrase && !passphrase) return;
    setBusy(true);
    try {
      const key = await rotateRecovery(hasPassphrase ? passphrase : undefined);
      setNewKey(key);
      setOpen(false);
      setPassphrase("");
    } catch (err) {
      if (err instanceof PasskeyPrfError && err.code === "cancelled") return;
      toast.error(
        hasPassphrase
          ? "That passphrase didn't work."
          : err instanceof PasskeyPrfError
            ? err.message
            : "That passkey couldn't unlock your vault.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    // The id lets the recovery-key banner deep-link here (open + scroll).
    // A row in the vault card, not a red section of its own: making a new
    // key is upkeep, so its button is a plain one and the confirm carries the
    // warning that the old key stops working.
    <div id="settings-recovery" className="scroll-mt-20">
      <SettingRow
        label="Recovery key"
        hint="Lost it, or think someone saw it? Make a new one."
        control={
          !open &&
          !newKey && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setOpen(true)}
            >
              <RefreshCw />
              New recovery key
            </Button>
          )
        }
      >
        {newKey ? (
          <RecoveryKeyPanel recoveryKey={newKey} email={email} />
        ) : open ? (
          // Inline confirm step; settings is already a dialog, so the
          // warning must not stack another one on top.
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Callout tone="destructive" role="alert">
            The old key stops working. Save the new one now; it's shown once.
          </Callout>
          {hasPassphrase && (
            <div className="grid gap-2">
              <Label htmlFor="settings-rotate-passphrase">
                Vault passphrase
              </Label>
              <PasswordInput
                id="settings-rotate-passphrase"
                autoComplete="current-password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                autoFocus
              />
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setPassphrase("");
              }}
            >
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={hasPassphrase && !passphrase}>
              {busy
                ? hasPassphrase
                  ? "Generating..."
                  : "Waiting for your passkey..."
                : hasPassphrase
                  ? "New recovery key"
                  : "Confirm with passkey"}
            </Button>
          </div>
        </form>
        ) : null}
      </SettingRow>
    </div>
  );
}
