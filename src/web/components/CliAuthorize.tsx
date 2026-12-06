import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { Check, Laptop, Terminal, X } from "lucide-react";
import { apiFetch } from "../api-fetch.ts";
import { fetchVault } from "../vault-api.ts";
import { vaultHasPassphrase } from "../lib/unlock-methods.ts";
import { normalizeUserCode } from "../../shared/device-code.ts";
import type { DeviceJwk } from "../../shared/device-seal.ts";
import { getPrfSecret, PasskeyPrfError } from "../lib/passkey-prf.ts";
import { preferredMethod, sealVaultKeyForCli, WrongPassphraseForCliError } from "../lib/cli-unlock.ts";
import { KlefMark } from "./KlefMark.tsx";
import { CanvasField } from "./PixelField.tsx";
import { ThemeToggle } from "./ThemeToggle.tsx";
import { Button } from "./ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card.tsx";
import { Input } from "./ui/input.tsx";
import { Label } from "./ui/label.tsx";
import { PasswordInput } from "./ui/password-input.tsx";
import { cn } from "../lib/utils.ts";

/**
 * Approving a `klef login` from the browser.
 *
 * The code is shown large and compared by eye: the terminal printed one, this
 * page shows one, and they must match. That comparison is the only thing
 * standing between this and someone talking a user into approving *their*
 * login, so the page says so in one line rather than assuming it is obvious.
 *
 * Same canvas and card as the sign-in page, since it is the next thing a
 * terminal sends you to. Reached with ?code= prefilled by the CLI, or typed
 * by hand.
 *
 * Approving also unlocks the CLI, unless "Ask for my passphrase every time" is
 * chosen. That hands the CLI the vault key, end to end: the page recovers it
 * from a passkey or the passphrase (the tab's own key cannot be exported, by
 * design), seals it to the public key the CLI sent, and the server only
 * relays the sealed blob. See lib/cli-unlock.ts.
 */
type Pending =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "found"; userCode: string; label: string; publicJwk: DeviceJwk }
  | { state: "error"; message: string }
  | { state: "approved"; unlocked: boolean }
  | { state: "denied" };

/**
 * How this account can unlock, learned once the request is found. A vault set
 * up with a passkey may have no passphrase, and then only the passkey is offered.
 */
type UnlockOffer =
  | { available: false }
  | { available: true; method: "passkey" | "passphrase"; passphrase: boolean };

/** What the page reaches outside itself for; the dev preview stands these in. */
export interface CliAuthorizeApi {
  fetch: typeof apiFetch;
  vault: typeof fetchVault;
  prf: typeof getPrfSecret;
}

const REAL_API: CliAuthorizeApi = { fetch: apiFetch, vault: fetchVault, prf: getPrfSecret };

export function CliAuthorize({ userId, api = REAL_API }: { userId: string; api?: CliAuthorizeApi }) {
  const [params] = useSearchParams();
  const prefilled = params.get("code") ?? "";
  const [typed, setTyped] = useState(prefilled);
  const [pending, setPending] = useState<Pending>({ state: "idle" });
  // Which decision is in flight, so only that button spins.
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [offer, setOffer] = useState<UnlockOffer>({ available: false });
  const [method, setMethod] = useState<"passkey" | "passphrase">("passphrase");
  const [passphrase, setPassphrase] = useState("");
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const look = useCallback(
    async (raw: string) => {
      const code = normalizeUserCode(raw);
      if (!code) {
        setPending({ state: "error", message: "That code doesn't look right." });
        return;
      }
      setPending({ state: "loading" });
      try {
        const res = await api.fetch(`/api/cli/device/pending/${encodeURIComponent(code)}`);
        const body = (await res.json()) as
          | { ok: true; userCode: string; label: string; publicJwk: DeviceJwk }
          | { ok: false; error: string };
        if (!res.ok || !body.ok) {
          setPending({
            state: "error",
            message: body.ok ? "Something went wrong." : body.error,
          });
          return;
        }
        setPending({ state: "found", userCode: body.userCode, label: body.label, publicJwk: body.publicJwk });
        // Offer to unlock the CLI too, the way this account can unlock: a
        // passkey when one is set up for it, the passphrase otherwise. No vault
        // yet means nothing to hand over.
        try {
          const vault = await api.vault();
          const passphrase = vaultHasPassphrase(vault);
          const passkeys = (vault.passkeyWraps ?? []).length > 0;
          if (vault.exists && vault.keyMaterial && (passphrase || passkeys)) {
            const preferred = preferredMethod(vault.passkeyWraps);
            setOffer({ available: true, method: preferred, passphrase });
            setMethod(preferred);
          }
        } catch {
          setOffer({ available: false });
        }
      } catch (err) {
        setPending({
          state: "error",
          message: err instanceof Error ? err.message : "Something went wrong.",
        });
      }
    },
    [api],
  );

  useEffect(() => {
    if (prefilled) void look(prefilled);
  }, [prefilled, look]);

  /** Unlocking is the default; `unlock: false` is the quiet sign-in-only path. */
  async function decide(deny: boolean, unlock = true) {
    if (pending.state !== "found") return;
    setBusy(deny ? "deny" : "approve");
    setUnlockError(null);
    try {
      let sealedVaultKey = null;
      const unlocking = !deny && unlock && offer.available;
      if (unlocking) {
        try {
          sealedVaultKey = await sealVaultKeyForCli(
            method === "passkey" ? { kind: "passkey" } : { kind: "passphrase", passphrase },
            { publicJwk: pending.publicJwk, userCode: pending.userCode, userId },
            { vault: api.vault, prf: api.prf },
          );
        } catch (err) {
          // Nothing was approved; the user can retry, switch method, or
          // approve without unlocking.
          if (err instanceof PasskeyPrfError && err.code === "cancelled") return;
          setUnlockError(
            err instanceof WrongPassphraseForCliError
              ? "That passphrase didn't unlock your vault."
              : err instanceof PasskeyPrfError
                ? err.message
                : "That couldn't unlock your vault. Try your passphrase instead.",
          );
          return;
        } finally {
          setPassphrase("");
        }
      }
      const res = await api.fetch("/api/cli/device/approve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userCode: pending.userCode, deny, sealedVaultKey }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !body.ok) {
        setPending({ state: "error", message: body.error ?? "Something went wrong." });
        return;
      }
      setPending(deny ? { state: "denied" } : { state: "approved", unlocked: sealedVaultKey !== null });
    } finally {
      setBusy(null);
    }
  }

  const asking = pending.state === "idle" || pending.state === "error" || pending.state === "loading";
  const unlocking = offer.available;

  return (
    <main className="klef-screen klef-canvas bg-sidebar flex min-h-svh flex-col items-center justify-center gap-6 px-4 py-10">
      <CanvasField />
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>

      <div className="text-foreground">
        <KlefMark className="size-9" />
      </div>

      <Card className="w-full max-w-sm">
        {pending.state === "approved" ? (
          <Result
            tone="success"
            icon={<Check className="size-5" />}
            title="Terminal connected"
          >
            {pending.unlocked
              ? "Signed in and unlocked. Head back to your terminal."
              : offer.available && !offer.passphrase
                ? "Signed in. To unlock it, approve another klef login here."
                : "Signed in. Your terminal will ask for your passphrase."}
          </Result>
        ) : pending.state === "denied" ? (
          <Result
            tone="muted"
            icon={<X className="size-5" />}
            title="Request denied"
          >
            That terminal was not signed in. If you didn't start this, there is
            nothing else to do.
          </Result>
        ) : (
          <>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg font-semibold">
                <Terminal className="text-muted-foreground size-4" aria-hidden="true" />
                Connect the CLI
              </CardTitle>
              <CardDescription>
                {pending.state === "found"
                  ? "A terminal wants to sign in as you."
                  : "Enter the code your terminal printed."}
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-5">
              {asking && (
                <form
                  className="flex flex-col gap-3"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    void look(typed);
                  }}
                >
                  <Label htmlFor="cli-code" className="sr-only">
                    Code from your terminal
                  </Label>
                  <Input
                    id="cli-code"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    placeholder="WDJB-MJHT"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    aria-invalid={pending.state === "error"}
                    className="h-11 text-center font-mono text-lg tracking-widest"
                  />
                  {pending.state === "error" && (
                    <p className="text-destructive text-sm">{pending.message}</p>
                  )}
                  <Button
                    type="submit"
                    loading={pending.state === "loading"}
                    disabled={!typed.trim()}
                  >
                    {pending.state === "loading" ? "Checking..." : "Continue"}
                  </Button>
                </form>
              )}

              {pending.state === "found" && (
                <>
                  {/* The comparison is the security check, so the code, the
                      device and the instruction read as one thing. */}
                  <div className="bg-muted/50 flex flex-col items-center gap-2 rounded-lg border px-4 py-4">
                    <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
                      <Laptop className="size-3.5" aria-hidden="true" />
                      {pending.label}
                    </span>
                    <span className="font-mono text-2xl tracking-widest">{pending.userCode}</span>
                    <span className="text-muted-foreground text-xs">
                      Check it matches your terminal.
                    </span>
                  </div>

                  {offer.available && (method === "passphrase" || unlockError) && (
                    <div className="flex flex-col gap-3">
                      {method === "passphrase" && (
                        <div className="flex flex-col gap-2">
                          <Label htmlFor="cli-passphrase" className="sr-only">
                            Vault passphrase
                          </Label>
                          <PasswordInput
                            id="cli-passphrase"
                            autoComplete="current-password"
                            placeholder="Vault passphrase"
                            aria-invalid={!!unlockError}
                            value={passphrase}
                            onChange={(e) => setPassphrase(e.target.value)}
                          />
                        </div>
                      )}
                      {unlockError && <p className="text-destructive text-sm">{unlockError}</p>}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      loading={busy === "deny"}
                      disabled={busy !== null}
                      onClick={() => void decide(true)}
                    >
                      Deny
                    </Button>
                    <Button
                      className="flex-1"
                      loading={busy === "approve"}
                      disabled={busy !== null || (unlocking && method === "passphrase" && passphrase === "")}
                      onClick={() => void decide(false)}
                    >
                      {busy === "approve" ? (
                        "Approving..."
                      ) : unlocking ? (
                        "Approve and unlock"
                      ) : (
                        "Approve"
                      )}
                    </Button>
                  </div>
                  {offer.available && (
                    // The two other ways, quiet under the buttons. "Approve and
                    // unlock" already says what the main one does; the second
                    // link says what skipping the unlock means for the user,
                    // in their words rather than "unlock".
                    <div className="text-muted-foreground -mt-1 flex flex-col items-center gap-1.5 text-xs">
                      {method === "passphrase" ? (
                        offer.method === "passkey" ? (
                          <MethodSwitch onClick={() => setMethod("passkey")}>Use your passkey instead</MethodSwitch>
                        ) : null
                      ) : offer.passphrase ? (
                        <MethodSwitch onClick={() => setMethod("passphrase")}>Use your passphrase instead</MethodSwitch>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void decide(false, false)}
                        title={
                          offer.passphrase
                            ? "Signs this terminal in but keeps no key on it, so it asks for your passphrase each time."
                            : "Signs this terminal in but keeps no key on it. Unlock it later by approving another klef login."
                        }
                        className="focus-ring rounded-sm underline underline-offset-2 transition-interactive hover:text-foreground disabled:opacity-50"
                      >
                        {offer.passphrase
                          ? "Shared computer? Ask for my passphrase every time"
                          : "Shared computer? Sign in without keeping the key"}
                      </button>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </>
        )}
      </Card>

      {(pending.state === "approved" || pending.state === "denied") && (
        <p className="text-muted-foreground -mt-2 text-xs">You can close this tab.</p>
      )}
    </main>
  );
}

function MethodSwitch({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className="text-muted-foreground hover:text-foreground focus-ring rounded-sm text-xs underline underline-offset-2 transition-interactive"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** The end of the flow: one icon, one line of what happened, what to do next. */
function Result({
  tone,
  icon,
  title,
  children,
}: {
  tone: "success" | "muted";
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-8 text-center" role="status">
      <span
        className={cn(
          "flex size-10 items-center justify-center rounded-full",
          tone === "success" ? "bg-success/10 text-success" : "bg-muted text-muted-foreground",
        )}
      >
        {icon}
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-muted-foreground text-sm text-pretty">{children}</p>
      </div>
    </div>
  );
}
