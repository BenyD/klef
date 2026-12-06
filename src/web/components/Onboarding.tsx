import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router";
import { ArrowRight, Check, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { signOut } from "../auth.ts";
import { clearDek } from "../dek-store.ts";
import { useFieldValidation } from "../lib/use-field-validation.ts";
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

// Two steps, each explaining itself where it matters: why the passphrase
// exists sits on the passphrase form, why the recovery key exists sits on the
// recovery key. No welcome screen to read before doing anything.
const STEPS = ["passphrase", "recovery"] as const;
type Step = (typeof STEPS)[number];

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
  const { runSetup, finishSetup } = useVault();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("passphrase");
  const [passphrase, setPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const validation = useFieldValidation<"passphrase" | "confirm">(schema);
  const [busy, setBusy] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState("");
  const [saved, setSaved] = useState(false);

  const stepIndex = STEPS.indexOf(step);
  const matches = confirm !== "" && confirm === passphrase;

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
                    {s === "passphrase" ? "Passphrase" : "Recovery key"}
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
              {step === "passphrase" && (
                <form onSubmit={onCreate} noValidate>
                  <StepHeader
                    title="Create your vault passphrase"
                    description="Your env files are encrypted with it in this browser before anything is sent. It is separate from your login, and Klef never sees it."
                  />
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
                  </FieldGroup>
                </form>
              )}

              {step === "recovery" && (
                <div>
                  <StepHeader
                    title="Save your recovery key"
                    description="Shown once. If you forget your passphrase, this is the only way back into your vault."
                  />
                  <div className="mt-6 flex flex-col gap-4">
                    <div
                      role="note"
                      className="border-warning/30 bg-warning/10 flex gap-2.5 rounded-lg border p-3"
                    >
                      <TriangleAlert className="text-warning mt-0.5 size-4 shrink-0" />
                      <p className="text-sm text-pretty">
                        <strong className="font-medium">
                          Klef cannot reset your passphrase.
                        </strong>{" "}
                        Lose both it and this key, and your data is gone for
                        good.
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
