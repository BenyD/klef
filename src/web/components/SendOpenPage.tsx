import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { Check, Clock, Copy, Download, Eye, FileText, TriangleAlert } from "lucide-react";
import { isSendKey, openSend, readSendFile, type StoredSend } from "../../shared/send.ts";
import { parseEnvText } from "../../shared/env-table.ts";
import { cn } from "../lib/utils.ts";
import { openStoredSend, sendStatus, type OpenedSend, type SendStatus, type SendStatusResult } from "../sends-api.ts";
import { expiryTime } from "../lib/sent-list.ts";
import { KlefMark } from "./KlefMark.tsx";
import { CanvasField } from "./PixelField.tsx";
import { Button } from "./ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card.tsx";
import { Skeleton } from "./ui/skeleton.tsx";
import { Textarea } from "./ui/textarea.tsx";
import { Label } from "./ui/label.tsx";
import { PasswordInput } from "./ui/password-input.tsx";

/**
 * Opening a one-time send (klef.sh/s/<id>#<key>). No account needed.
 *
 * The key is read from the fragment once, on the first render, and the
 * fragment is then cleared from the address bar, so it does not stay in the
 * tab's URL, history or a screenshot. Before Reveal the page only asks
 * whether the link still opens, which spends nothing, so link previews that
 * load the page cannot use up a view. Decryption happens
 * here; the server only ever hands over ciphertext. Nothing is stored.
 */
type State =
  | { state: "checking" }
  | { state: "ready" }
  | { state: "opening" }
  | { state: "passphrase"; stored: StoredSend; viewsLeft: number | null; error: string | null }
  | { state: "shown"; text: string; viewsLeft: number | null }
  | { state: "error"; message: string };

/**
 * The key after #, or null when it is missing or cut short. A truncated link
 * must fail here, before Reveal spends the one view on a key that cannot open
 * anything.
 */
function readFragmentKey(): string | null {
  const fragment = window.location.hash.replace(/^#/, "");
  return isSendKey(fragment) ? fragment : null;
}

const MISSING_END = "This link is missing its end, or it was cut short. Ask for the whole link again.";

export function SendOpenPage({
  open = openStoredSend,
  status = sendStatus,
}: {
  open?: (id: string) => Promise<OpenedSend>;
  status?: (id: string) => Promise<SendStatusResult>;
}) {
  const { id = "" } = useParams();
  // Read without side effects (StrictMode runs initializers twice). The
  // fragment stays in the address bar until the view is taken, so reloading
  // first, or after an open that failed (offline, rate limited), does not
  // break the link.
  const [fragmentKey] = useState(readFragmentKey);
  const clearFragment = () => {
    if (window.location.hash) history.replaceState(null, "", window.location.pathname);
  };
  const [page, setPage] = useState<State>(fragmentKey ? { state: "checking" } : { state: "error", message: MISSING_END });
  // What the link allows, read before Reveal without spending a view. Null
  // when the check failed for a reason other than the link being gone.
  const [info, setInfo] = useState<SendStatus | null>(null);
  const [passphrase, setPassphrase] = useState("");
  // Deriving the key from a passphrase takes a moment, so its button says so.
  const [unlocking, setUnlocking] = useState(false);

  useEffect(() => {
    if (!fragmentKey) return;
    let live = true;
    void status(id).then((r) => {
      if (!live) return;
      if (r.ok) setInfo(r.status);
      // Only a link the server says is gone stops here; a failed check
      // leaves Reveal to try.
      setPage(r.ok || !r.gone ? { state: "ready" } : { state: "error", message: r.message });
    });
    return () => {
      live = false;
    };
  }, [fragmentKey, id, status]);

  async function decrypt(stored: StoredSend, viewsLeft: number | null, pass?: string) {
    try {
      setPage({ state: "shown", text: await openSend(stored, fragmentKey!, pass), viewsLeft });
    } catch {
      if (stored.kdfParams) setPage({ state: "passphrase", stored, viewsLeft, error: pass ? "That passphrase does not open it. Try again." : null });
      else setPage({ state: "error", message: "This link does not open what was sent. Ask for it again." });
    }
  }

  async function reveal(pass?: string) {
    setPage({ state: "opening" });
    try {
      const { viewsLeft, ...stored } = await open(id);
      // The view is spent now; the key has no further use in the address bar.
      clearFragment();
      const left = viewsLeft ?? null;
      if (stored.kdfParams && !pass) setPage({ state: "passphrase", stored, viewsLeft: left, error: null });
      else await decrypt(stored, left, pass);
    } catch (e) {
      setPage({ state: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <div className="klef-screen klef-canvas bg-sidebar flex min-h-svh flex-col items-center justify-center gap-6 px-4 py-10">
      <CanvasField />
      <a href="/" className="text-foreground focus-ring rounded-sm" aria-label="Klef">
        <KlefMark className="size-9" />
      </a>
      <Card className="w-full max-w-md">
        <CardHeader>
          {page.state === "error" ? (
            <>
              <CardTitle className="flex items-center gap-2">
                <TriangleAlert className="text-warning size-4 shrink-0" aria-hidden="true" />
                This link did not open
              </CardTitle>
              <CardDescription role="alert" className="text-pretty">
                {page.message}
              </CardDescription>
            </>
          ) : (
            <>
              <CardTitle>{page.state === "shown" ? "Here is your secret" : "Someone sent you a secret"}</CardTitle>
              <CardDescription className="text-pretty">
                {page.state !== "shown"
                  ? "It is end-to-end encrypted. Only this link opens it."
                  : page.viewsLeft
                    ? `This link opens ${page.viewsLeft === 1 ? "once more" : `${page.viewsLeft} more times`}.`
                    : "Save it now. This link won't open again."}
              </CardDescription>
            </>
          )}
        </CardHeader>
        {page.state !== "error" && (
        <CardContent className="flex flex-col gap-4">
          {(page.state === "checking" || page.state === "ready" || page.state === "opening") && (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void reveal(info?.passphrase ? passphrase : undefined);
              }}
            >
              <ul className="text-muted-foreground flex min-h-12 flex-col gap-2 text-sm" aria-busy={page.state === "checking"}>
                {page.state === "checking" ? (
                  <>
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-4 w-56" />
                  </>
                ) : info ? (
                  <>
                    <li className="flex items-start gap-2">
                      <Eye className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      {info.viewsLeft === 1 ? "Opens once, so be ready to save it" : `${info.viewsLeft} opens left`}
                    </li>
                    <li className="flex items-start gap-2">
                      <Clock className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      Expires {expiryTime(new Date(info.expiresAt))}
                    </li>
                  </>
                ) : (
                  <li className="text-pretty">This link may open only once, so be ready to save it.</li>
                )}
              </ul>
              {/* Asked before the view is spent, so someone who doesn't have it
                  yet doesn't use up the link finding out. */}
              {info?.passphrase && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="send-passphrase">Passphrase</Label>
                  <PasswordInput
                    id="send-passphrase"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    disabled={page.state === "opening"}
                    autoFocus
                  />
                  <span className="text-muted-foreground text-xs">Ask the sender if you don't have it.</span>
                </div>
              )}
              <Button
                type="submit"
                loading={page.state === "opening"}
                disabled={page.state !== "ready" || (!!info?.passphrase && !passphrase)}
              >
                <Eye />
                {page.state === "opening" ? "Opening..." : "Reveal"}
              </Button>
            </form>
          )}
          {page.state === "passphrase" && (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                setUnlocking(true);
                void decrypt(page.stored, page.viewsLeft, passphrase).finally(() => setUnlocking(false));
              }}
            >
              <Label htmlFor="send-passphrase">Passphrase</Label>
              <PasswordInput
                id="send-passphrase"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                aria-invalid={!!page.error}
                autoFocus
              />
              {page.error && <span role="alert" className="text-destructive text-sm">{page.error}</span>}
              <Button type="submit" loading={unlocking} disabled={!passphrase}>
                {unlocking ? "Opening..." : "Open"}
              </Button>
              {/* The view is already taken; reloading would lose it. */}
              <span className="text-muted-foreground text-xs text-pretty">Keep this tab open. The link may not open again.</span>
            </form>
          )}
          {page.state === "shown" && <Shown text={page.text} />}
        </CardContent>
        )}
      </Card>
      <p className="text-muted-foreground max-w-md text-center text-xs text-pretty">
        Sent with Klef, so secrets stay out of chat and email.{" "}
        <a href="/" className="focus-ring rounded-sm underline underline-offset-4">
          Try it free
        </a>
      </p>
    </div>
  );
}

/** The opened value: one secret, or a file with a download. */
function Shown({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const file = readSendFile(text);
  const value = file ? file.content : text;
  const keys = file ? parseEnvText(file.content).filter((l) => l.kind === "entry").length : 0;
  const copy = () =>
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  const download = () => {
    // Made here, from memory: nothing is fetched or stored.
    const url = URL.createObjectURL(new Blob([value], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = file!.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  const lines = value.replace(/\n$/, "").split("\n").length;
  return (
    <>
      {file && (
        <p className="flex items-center gap-2 text-sm">
          <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
          <span className="truncate font-mono text-xs font-medium">{file.name}</span>
          {keys > 0 && <span className="text-muted-foreground text-xs">{keys === 1 ? "1 variable" : `${keys} variables`}</span>}
        </p>
      )}
      <Textarea
        readOnly
        value={value}
        aria-label={file ? `Contents of ${file.name}` : "The secret"}
        rows={Math.min(file ? 14 : 8, Math.max(1, lines))}
        className={cn("field-sizing-fixed resize-none font-mono text-xs", file ? "whitespace-pre" : "break-all")}
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className={cn("grid gap-2", file && "grid-cols-2")}>
        <Button variant={file ? "outline" : "default"} onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied" : "Copy"}
        </Button>
        {file && (
          <Button onClick={download}>
            <Download />
            Download
          </Button>
        )}
      </div>
    </>
  );
}
