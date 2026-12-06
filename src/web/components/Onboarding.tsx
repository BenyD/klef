import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router";
import { ArrowRight, Check, Fingerprint, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { authClient, signOut } from "../auth.ts";
import { clearDek } from "../dek-store.ts";
import { useFieldValidation } from "../lib/use-field-validation.ts";
import { PasskeyPrfError } from "../lib/passkey-prf.ts";
import {
  PasskeyRegistrationError,
  passkeyUnlockSupported,
  registerUnlockPasskey,
  type AddPasskey,
  type RegisteredUnlockPasskey,
} from "../lib/passkey-setup.ts";
import { isStaleSession, staleSessionToast } from "../lib/stale-session.ts";
import { useVault } from "../vault-context.ts";
import { Button } from "./ui/button.tsx";
import { Checkbox } from "./ui/checkbox.tsx";
import { Field, FieldError, FieldGroup, FieldLabel } from "./ui/field.tsx";
import { PasswordInput } from "./ui/password-input.tsx";
import { KlefMark } from "./KlefMark.tsx";
import { RecoveryKeyPanel } from "./RecoveryKeyPanel.tsx";
import { StrengthMeter } from "./StrengthMeter.tsx";
import { ThemeToggle } from "./ThemeToggle.tsx";
import { cn } from "../lib/utils.ts";

// Two steps, each explaining itself where it matters: why the unlock method
// exists sits on its own step, why the recovery key exists sits on the
// recovery key. No welcome screen to read before doing anything.
//
// The first step is a passkey: it signs in and unlocks with one touch, and its
// PRF secret wraps the vault key (no passphrase is created). A browser or
// authenticator without PRF falls back to today's passphrase form, and the
// passkey step offers that form as a quiet link too.
const STEPS = ["unlock", "recovery"] as const;
type Step = (typeof STEPS)[number];
type UnlockKind = "passkey" | "passphrase";

/** WebAuthn at all; whether it has PRF is asked after (passkeyUnlockSupported). */
function webAuthnAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";
}

const schema = z
  .object({
    passphrase: z.string().min(8, "Use at least 8 characters"),
    confirm: z.string(),
  })
  .refine((d) => d.passphrase === d.confirm, {
    message: "Passphrases don't match",
    path: ["confirm"],
  });

export function Onboarding({ email }: { email: string }) {
  const { runSetup, runPasskeySetup, finishSetup } = useVault();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("unlock");
  // Passkey first where the browser can make one; the passphrase otherwise.
  const [kind, setKind] = useState<UnlockKind>(() => (webAuthnAvailable() ? "passkey" : "passphrase"));
  // Set when the passphrase form is shown because passkeys can't unlock here
  // (not because the person chose it), to say what would make them work.
  const [noPasskeyHere, setNoPasskeyHere] = useState(() => !webAuthnAvailable());
  const [passphrase, setPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const validation = useFieldValidation<"passphrase" | "confirm">(schema);
  const [busy, setBusy] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  // A passkey registered on an earlier try whose vault setup then failed, so
  // a retry asks for it again rather than making a second one.
  const registered = useRef<Omit<RegisteredUnlockPasskey, "prfSecret"> | null>(null);
  const [recoveryKey, setRecoveryKey] = useState("");
  const [saved, setSaved] = useState(false);

  const stepIndex = STEPS.indexOf(step);
  const matches = confirm !== "" && confirm === passphrase;

  // Browsers that can say up front that they have no PRF skip straight to
  // the passphrase form.
  useEffect(() => {
    if (!webAuthnAvailable()) return;
    let cancelled = false;
    void passkeyUnlockSupported().then((ok) => {
      if (cancelled || ok) return;
      setKind("passphrase");
      setNoPasskeyHere(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function switchToPassphrase() {
    setPasskeyError(null);
    setKind("passphrase");
  }

  async function onCreatePasskey() {
    setBusy(true);
    setPasskeyError(null);
    let prfSecret: Uint8Array | undefined;
    try {
      if (!registered.current) {
        const made = await registerUnlockPasskey(
          authClient.passkey.addPasskey as unknown as AddPasskey,
        );
        registered.current = { id: made.id, credentialId: made.credentialId };
        prfSecret = made.prfSecret;
      }
      setRecoveryKey(await runPasskeySetup(registered.current, prfSecret));
      setStep("recovery");
    } catch (err) {
      if (err instanceof PasskeyPrfError) {
        if (err.code === "cancelled") return;
        // The passkey works for sign-in but can't unlock: use a passphrase.
        setKind("passphrase");
        setNoPasskeyHere(true);
        return;
      }
      if (err instanceof PasskeyRegistrationError && isStaleSession(err)) {
        staleSessionToast("Creating a passkey");
        return;
      }
      setPasskeyError(err instanceof Error ? err.message : String(err));
    } finally {
      prfSecret?.fill(0);
      setBusy(false);
    }
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (
      !validation.validateAll({ passphrase, confirm }, ["passphrase", "confirm"])
    ) {
      return;
    }
    setBusy(true);
    try {
      setRecoveryKey(await runSetup(passphrase));
      setStep("recovery");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onSignOut() {
    await clearDek();
    await signOut();
    navigate("/");
  }

  return (
    <div className="klef-screen relative flex min-h-svh flex-col items-center justify-center overflow-hidden px-4 py-10">
      <WorkbenchBackdrop />
      <div className="bg-sidebar/80 absolute inset-0" aria-hidden="true" />

      <div className="absolute top-4 right-4 z-20">
        <ThemeToggle />
      </div>

      <div className="relative z-10 flex w-full max-w-md flex-col gap-4">
        <div className="bg-background shadow-overlay rounded-xl border p-6 sm:p-8">
          <div className="mb-6 flex items-center gap-3">
            <div className="bg-primary text-primary-foreground flex size-7 shrink-0 items-center justify-center rounded-lg">
              <KlefMark className="size-4" />
            </div>
            <ol
              aria-label="Setup progress"
              className="flex flex-1 items-center gap-1.5"
            >
              {STEPS.map((s, i) => (
                <li
                  key={s}
                  aria-current={i === stepIndex ? "step" : undefined}
                  className={cn(
                    "h-1 flex-1 rounded-full transition-colors duration-(--duration-slow)",
                    i <= stepIndex ? "bg-primary" : "bg-border",
                  )}
                >
                  <span className="sr-only">
                    {s === "recovery" ? "Recovery key" : kind === "passkey" ? "Passkey" : "Passphrase"}
                    {i < stepIndex ? ", done" : ""}
                  </span>
                </li>
              ))}
            </ol>
            <span className="text-muted-foreground text-xs tabular-nums">
              {stepIndex + 1} of {STEPS.length}
            </span>
          </div>

          <StepViewport>
            <div key={step} className="klef-step">
              {step === "unlock" && kind === "passkey" && (
                <div>
                  <StepHeader
                    title="Create a passkey to unlock your vault"
                    description="Your env files are encrypted in this browser before anything is sent. A passkey (Face ID, Touch ID, Windows Hello or a security key) unlocks them with one touch, and Klef never sees the key."
                  />
                  <div className="mt-6 flex flex-col gap-3">
                    <Button
                      className="w-full"
                      loading={busy}
                      onClick={() => void onCreatePasskey()}
                    >
                      {busy ? (
                        "Waiting for your passkey..."
                      ) : (
                        <>
                          <Fingerprint />
                          Create passkey
                        </>
                      )}
                    </Button>
                    {passkeyError && (
                      <p role="alert" className="text-destructive text-sm">
                        {passkeyError}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={switchToPassphrase}
                      className="text-muted-foreground hover:text-foreground focus-ring self-center rounded-sm text-xs underline underline-offset-4 transition-interactive disabled:opacity-50"
                    >
                      Use a passphrase instead
                    </button>
                  </div>
                </div>
              )}

              {step === "unlock" && kind === "passphrase" && (
                <form onSubmit={onCreate} noValidate>
                  <StepHeader
                    title="Create your vault passphrase"
                    description="Your env files are encrypted with it in this browser before anything is sent. It is separate from your login, and Klef never sees it."
                  />
                  {noPasskeyHere && (
                    <p className="text-muted-foreground mt-3 text-xs text-pretty">
                      A browser with passkey support can unlock with one touch instead.
                    </p>
                  )}
                  <FieldGroup className="mt-6">
                    <Field>
                      <FieldLabel htmlFor="passphrase">Passphrase</FieldLabel>
                      <PasswordInput
                        id="passphrase"
                        autoComplete="new-password"
                        aria-invalid={!!validation.errors.passphrase}
                        value={passphrase}
                        onChange={(e) => {
                          setPassphrase(e.target.value);
                          validation.change({
                            passphrase: e.target.value,
                            confirm,
                          });
                        }}
                        onBlur={() =>
                          validation.blur("passphrase", { passphrase, confirm })
                        }
                        autoFocus
                      />
                      <StrengthMeter value={passphrase} />
                      {validation.errors.passphrase && (
                        <FieldError>{validation.errors.passphrase}</FieldError>
                      )}
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="confirm">Type it again</FieldLabel>
                      <PasswordInput
                        id="confirm"
                        autoComplete="new-password"
                        aria-invalid={!!validation.errors.confirm}
                        aria-describedby={matches ? "confirm-match" : undefined}
                        value={confirm}
                        onChange={(e) => {
                          setConfirm(e.target.value);
                          validation.change({
                            passphrase,
                            confirm: e.target.value,
                          });
                        }}
                        onBlur={() =>
                          validation.blur("confirm", { passphrase, confirm })
                        }
                      />
                      {validation.errors.confirm ? (
                        <FieldError>{validation.errors.confirm}</FieldError>
                      ) : (
                        matches && (
                          <p
                            id="confirm-match"
                            className="text-success flex items-center gap-1.5 text-xs"
                          >
                            <Check className="size-3" />
                            Passphrases match
                          </p>
                        )
                      )}
                    </Field>
                    <Button type="submit" className="w-full" loading={busy}>
                      {busy ? (
                        "Creating your vault..."
                      ) : (
                        <>
                          Continue
                          <ArrowRight />
                        </>
                      )}
                    </Button>
                    {!noPasskeyHere && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setKind("passkey")}
                        className="text-muted-foreground hover:text-foreground focus-ring self-center rounded-sm text-xs underline underline-offset-4 transition-interactive disabled:opacity-50"
                      >
                        Use a passkey instead
                      </button>
                    )}
                  </FieldGroup>
                </form>
              )}

              {step === "recovery" && (
                <div>
                  <StepHeader
                    title="Save your recovery key"
                    description={
                      kind === "passkey"
                        ? "Shown once. If you lose your passkey, this is the only way back into your vault."
                        : "Shown once. If you forget your passphrase, this is the only way back into your vault."
                    }
                  />
                  <div className="mt-6 flex flex-col gap-4">
                    <div
                      role="note"
                      className="border-warning/30 bg-warning/10 flex gap-2.5 rounded-lg border p-3"
                    >
                      <TriangleAlert className="text-warning mt-0.5 size-4 shrink-0" />
                      <p className="text-sm text-pretty">
                        <strong className="font-medium">
                          {kind === "passkey"
                            ? "Klef cannot unlock your vault for you."
                            : "Klef cannot reset your passphrase."}
                        </strong>{" "}
                        {kind === "passkey"
                          ? "Lose your passkey and this key, and your data is gone for good."
                          : "Lose both it and this key, and your data is gone for good."}
                      </p>
                    </div>
                    <RecoveryKeyPanel
                      recoveryKey={recoveryKey}
                      email={email}
                      onSaved={() => setSaved(true)}
                    />
                    <p className="text-muted-foreground text-xs text-pretty">
                      A password manager is a good home for it. Copy or Download
                      ticks the box below for you.
                    </p>
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={saved}
                        onCheckedChange={(checked) => setSaved(checked === true)}
                      />
                      <span>I've saved my recovery key</span>
                    </label>
                    <Button
                      className="w-full"
                      disabled={!saved}
                      onClick={finishSetup}
                    >
                      Enter Klef
                      <ArrowRight />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </StepViewport>
        </div>

        {/* Who is setting up, so a wrong account is caught before the vault
            exists, and the way out if it is. */}
        <p className="text-muted-foreground flex flex-wrap items-center justify-center gap-x-1 text-xs">
          <span>
            Signed in as <span className="text-foreground">{email}</span>.
          </span>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="hover:text-foreground focus-ring rounded-sm underline underline-offset-4 transition-interactive"
          >
            Not you? Sign out
          </button>
        </p>
      </div>
    </div>
  );
}

// Animates the card height as steps swap (and as validation errors or the
// strength meter appear), instead of snapping. Content is measured, so the
// transition tracks anything that changes the step's natural height.
function StepViewport({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();

  useEffect(() => {
    const el = inner.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      style={{ height }}
      className="overflow-y-hidden transition-[height] duration-300 ease-out motion-reduce:transition-none"
    >
      {/* pb-1 keeps bottom focus rings clear of the clip edge. */}
      <div ref={inner} className="pb-1">
        {children}
      </div>
    </div>
  );
}

function StepHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-muted-foreground text-sm">{description}</p>
    </div>
  );
}

// Decorative, blurred hint of the workbench behind the modal, so onboarding
// feels like the last step before entering the app. Non-interactive.
function WorkbenchBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 select-none opacity-40 blur-sm"
    >
      <div className="flex h-14 items-center gap-2 border-b px-4">
        <div className="bg-primary/80 size-6 rounded-md" />
        <div className="bg-muted h-6 w-24 rounded-md" />
        <div className="text-muted-foreground/40">/</div>
        <div className="bg-muted h-6 w-20 rounded-md" />
        <div className="text-muted-foreground/40">/</div>
        <div className="bg-muted h-6 w-16 rounded-md" />
        <div className="ml-auto flex gap-2">
          <div className="bg-muted size-6 rounded-md" />
          <div className="bg-muted size-6 rounded-md" />
        </div>
      </div>
    </div>
  );
}
