import { useEffect, useRef, useState, type FormEvent } from "react";
import { Fingerprint } from "lucide-react";
import { toast } from "sonner";
import { findPasskey } from "../auth.ts";
import { VaultWriteError } from "../vault-api.ts";
import { PasskeyPrfError } from "../lib/passkey-prf.ts";
import { applyRememberDevice, remembersDevice } from "../lib/auto-lock.ts";
import { getUnlockOffer, setUnlockOffer } from "../lib/unlock-offer.ts";
import { useVault } from "../vault-context.ts";
import { AuthShell } from "./AuthShell.tsx";
import { Button } from "./ui/button.tsx";
import { Checkbox } from "./ui/checkbox.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card.tsx";
import { Field, FieldError, FieldGroup, FieldLabel } from "./ui/field.tsx";
import { Input } from "./ui/input.tsx";
import { Label } from "./ui/label.tsx";
import { PasswordInput } from "./ui/password-input.tsx";
import { StrengthMeter } from "./StrengthMeter.tsx";

type Mode = "passphrase" | "recovery" | "passkey";

export function UnlockScreen() {
  const {
    unlock,
    recoverAndReset,
    passkeyWraps,
    unlockWithPasskey,
    enrollPasskey,
    hasPassphrase,
  } = useVault();
  // A vault set up with a passkey has no passphrase: lead with the passkey
  // and offer the recovery key, with no empty passphrase field to stare at.
  const home: Mode = hasPassphrase ? "passphrase" : "passkey";
  const [mode, setMode] = useState<Mode>(home);
  const [value, setValue] = useState("");
  // Recovery implies the passphrase is lost, so that mode also collects its
  // replacement and both happen in one submit.
  const [newPassphrase, setNewPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  // Opt-in, per device: starts from what this browser already chose, and
  // takes effect only once an unlock succeeds. Clearing it is the revoke.
  const [remember, setRemember] = useState(() => remembersDevice());

  // Signed in with a passkey that isn't set up to unlock: offer to turn that
  // on with this passphrase, so next time one touch does both. Opt-in.
  const [offer] = useState(getUnlockOffer);
  const canEnroll = offer !== null && !passkeyWraps.some((w) => w.credentialId === offer);
  const [enroll, setEnroll] = useState(false);

  // Runs once the vault is open and this screen is gone, so it reports by
  // toast, and a failure never costs the unlock.
  async function enrollSignInPasskey(credentialId: string, passphrase: string) {
    try {
      const passkey = await findPasskey(credentialId);
      if (!passkey) throw new Error("Passkey not found");
      await enrollPasskey(passphrase, passkey);
      setUnlockOffer(null);
      toast.success("Next time, your passkey signs you in and unlocks your vault");
    } catch {
      toast.error("Passkey unlock wasn't turned on", {
        description: "You can turn it on in Settings, Security, Passkeys.",
      });
    }
  }

  // Passkey unlock is the least-effort path, so ask for it on arrival
  // instead of waiting for a click. Once per visit: a dismissed prompt
  // falls back to the passphrase form without an error, and the button
  // stays for a second try.
  const autoPrompted = useRef(false);
  useEffect(() => {
    if (autoPrompted.current || passkeyWraps.length === 0) return;
    autoPrompted.current = true;
    void onPasskey();
  });

  async function onPasskey() {
    setError(null);
    setFieldError(null);
    setPasskeyBusy(true);
    try {
      await unlockWithPasskey();
      applyRememberDevice(remember);
      // On success the vault status flips and this screen unmounts.
    } catch (err) {
      // A dismissed prompt is not an error worth messaging.
      if (!(err instanceof PasskeyPrfError && err.code === "cancelled")) {
        setError(
          err instanceof PasskeyPrfError
            ? err.message
            : "That passkey couldn't unlock your vault.",
        );
      }
      setPasskeyBusy(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldError(null);
    if (mode === "recovery") {
      if (newPassphrase.length < 8) {
        setFieldError("Use at least 8 characters");
        return;
      }
      if (newPassphrase !== confirm) {
        setFieldError("Passphrases don't match");
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === "passphrase") await unlock(value);
      else await recoverAndReset(value, newPassphrase);
      applyRememberDevice(remember);
      // On success the vault status flips to "unlocked" and this screen unmounts.
      if (mode === "passphrase" && canEnroll && enroll) {
        void enrollSignInPasskey(offer, value);
      }
    } catch (err) {
      // A write failure means the recovery key was RIGHT; don't blame it.
      setError(
        err instanceof VaultWriteError
          ? "Your new passphrase couldn't be saved. Check your connection and try again."
          : mode === "passphrase"
            ? "That passphrase didn't work."
            : "That recovery key didn't work.",
      );
      setBusy(false);
    }
  }

  function switchMode(next: Mode) {
    setMode(next);
    setValue("");
    setNewPassphrase("");
    setConfirm("");
    setError(null);
    setFieldError(null);
  }

  // A passkey that can unlock leads: it is one touch, and the passphrase
  // form stays below as the fallback.
  const passkeyFirst = mode === "passphrase" && passkeyWraps.length > 0;

  return (
    <AuthShell>
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            Unlock your vault
          </CardTitle>
          <CardDescription>
            {mode === "recovery"
              ? hasPassphrase
                ? "Enter your recovery key and choose a new vault passphrase."
                : "Enter your recovery key and choose a vault passphrase."
              : mode === "passkey"
                ? "Use your passkey to decrypt your vault."
                : passkeyFirst
                  ? "Use your passkey or your vault passphrase."
                  : "Enter your vault passphrase to decrypt your vault."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {passkeyFirst && (
            <>
              <Button
                type="button"
                className="w-full"
                disabled={busy}
                loading={passkeyBusy}
                onClick={() => void onPasskey()}
              >
                <Fingerprint />
                {passkeyBusy ? "Waiting for your passkey..." : "Unlock with passkey"}
              </Button>
              <div className="text-muted-foreground my-4 flex items-center gap-3 text-xs">
                <span className="bg-border h-px flex-1" aria-hidden="true" />
                or
                <span className="bg-border h-px flex-1" aria-hidden="true" />
              </div>
            </>
          )}
          {mode === "passkey" ? (
            <div className="flex flex-col gap-4">
              <Button
                type="button"
                className="w-full"
                loading={passkeyBusy}
                onClick={() => void onPasskey()}
              >
                <Fingerprint />
                {passkeyBusy ? "Waiting for your passkey..." : "Unlock with passkey"}
              </Button>
              {error && (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              )}
              <RememberDevice remember={remember} onChange={setRemember} />
            </div>
          ) : (
            <form onSubmit={onSubmit} noValidate>
              <FieldGroup>
                <Field>
                  {/* Recovery adds two fields, so all three get marked. */}
                  <FieldLabel htmlFor="unlock" required={mode === "recovery"}>
                    {mode === "passphrase" ? "Vault passphrase" : "Recovery key"}
                  </FieldLabel>
                  {mode === "passphrase" ? (
                    <PasswordInput
                      id="unlock"
                      autoComplete="current-password"
                      aria-invalid={!!error}
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      autoFocus={!passkeyFirst}
                    />
                  ) : (
                    <Input
                      id="unlock"
                      type="text"
                      spellCheck={false}
                      autoComplete="off"
                      aria-invalid={!!error}
                      placeholder="KLEF-XXXXX-XXXXX"
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      autoFocus
                    />
                  )}
                  {error && <FieldError>{error}</FieldError>}
                </Field>
                {mode === "recovery" && (
                  <>
                    <Field>
                      <FieldLabel htmlFor="new-passphrase" required>
                        New vault passphrase
                      </FieldLabel>
                      <PasswordInput
                        id="new-passphrase"
                        autoComplete="new-password"
                        aria-invalid={!!fieldError}
                        value={newPassphrase}
                        onChange={(e) => setNewPassphrase(e.target.value)}
                      />
                      <StrengthMeter value={newPassphrase} />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="confirm-passphrase" required>
                        Confirm passphrase
                      </FieldLabel>
                      <PasswordInput
                        id="confirm-passphrase"
                        autoComplete="new-password"
                        aria-invalid={!!fieldError}
                        value={confirm}
                        onChange={(e) => setConfirm(e.target.value)}
                      />
                      {fieldError && <FieldError>{fieldError}</FieldError>}
                    </Field>
                  </>
                )}
                <div className="grid gap-3">
                  {mode === "passphrase" && canEnroll && (
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="enroll-passkey"
                        checked={enroll}
                        onCheckedChange={(checked) => setEnroll(checked === true)}
                      />
                      <Label htmlFor="enroll-passkey" className="font-normal">
                        Unlock with my passkey next time
                      </Label>
                    </div>
                  )}
                  <RememberDevice remember={remember} onChange={setRemember} />
                </div>
                <Button
                  type="submit"
                  variant={passkeyFirst ? "outline" : "default"}
                  className="w-full"
                  loading={busy}
                  disabled={
                    !value ||
                    (mode === "recovery" && (!newPassphrase || !confirm))
                  }
                >
                  {busy
                    ? "Unlocking..."
                    : mode === "passphrase"
                      ? "Unlock"
                      : hasPassphrase
                        ? "Reset passphrase and unlock"
                        : "Set passphrase and unlock"}
                </Button>
              </FieldGroup>
            </form>
          )}
          <Button
            variant="link"
            size="sm"
            className="text-muted-foreground mt-2 h-auto w-full font-normal"
            onClick={() => switchMode(mode === "recovery" ? home : "recovery")}
          >
            {mode === "passphrase"
              ? "Forgot your passphrase? Use your recovery key"
              : mode === "passkey"
                ? "Use your recovery key"
                : hasPassphrase
                  ? "Use your passphrase instead"
                  : "Unlock with your passkey instead"}
          </Button>
        </CardContent>
      </Card>
    </AuthShell>
  );
}

// One line, and the label carries the caveat: an earlier tooltip opened over
// the passphrase field, and a second line of hint left the checkbox sitting
// awkwardly.
function RememberDevice({
  remember,
  onChange,
}: {
  remember: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox
        id="remember-device"
        checked={remember}
        onCheckedChange={(checked) => onChange(checked === true)}
      />
      <Label htmlFor="remember-device" className="font-normal">
        Trust this device for 7 days
      </Label>
    </div>
  );
}
