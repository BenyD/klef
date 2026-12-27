import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Ban, Check, CheckCheck, Clock, Copy, History, Hourglass, KeyRound } from "lucide-react";
import { toast } from "sonner";
import type { SendSummary } from "../../shared/api-types.ts";
import { createSend, MAX_SEND_BYTES, sendFileText, sendUrl } from "../../shared/send.ts";
import { DEFAULT_SEND_EXPIRY, listSends, revokeSend, SEND_EXPIRY_OPTIONS, uploadSend } from "../sends-api.ts";
import { agoTime, expiryTime, opensLabel, rememberSendLabel, sendLabels, sentDetail, splitSent } from "../lib/sent-list.ts";
import { cn } from "../lib/utils.ts";
import { Button } from "./ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog.tsx";
import { Input } from "./ui/input.tsx";
import { Label } from "./ui/label.tsx";
import { PasswordInput } from "./ui/password-input.tsx";
import { Skeleton } from "./ui/skeleton.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select.tsx";
import { Textarea } from "./ui/textarea.tsx";

/**
 * What to prefill. A value from a file's row has its key as the label; a
 * file (all of it, or the selected rows) also has `file`, its name, which is
 * sent inside the encrypted text so the recipient can download it.
 */
export type SendInitial = { label: string; value: string; file?: string };

// One secret, once, to anyone (docs: Sends). Encrypted here under a key that
// goes only into the link's fragment; the server keeps the ciphertext and
// hands it out once. Three views in one dialog: write it, take its link, and
// the links sent before, with Revoke.
export function SendSecretDialog({
  open,
  initial,
  onClose,
}: {
  open: boolean;
  /** Prefill from a file's row: the key name labels it, the value is the secret. */
  initial?: SendInitial | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">{open && <SendBody initial={initial ?? null} onClose={onClose} />}</DialogContent>
    </Dialog>
  );
}

type Made = { link: string; expiresAt: Date; views: number; passphrase: boolean };

function SendBody({ initial, onClose }: { initial: SendInitial | null; onClose: () => void }) {
  // Dropped by "Send another", which starts blank rather than as the same file.
  const [prefill, setPrefill] = useState(initial);
  const [made, setMade] = useState<Made | null>(null);
  const [showSent, setShowSent] = useState(false);

  const [title, description] = showSent
    ? ["Sent links", "Revoke a link and it stops opening at once."]
    : made
      ? ["Your link is ready", "Copy it now. Klef can't show it again."]
      : [prefill ? `Send ${prefill.label}` : "Send a secret", "They open it in any browser, no account needed."];

  return (
    <>
      <DialogHeader>
        <DialogTitle className="truncate">{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {/* Hidden, not unmounted, so looking at Sent links keeps what was typed. */}
      {!made && (
        <div hidden={showSent}>
          <NewSend initial={prefill} onMade={setMade} onShowSent={() => setShowSent(true)} />
        </div>
      )}
      {made && !showSent && (
        <MadeLink
          made={made}
          onAnother={() => {
            setPrefill(null);
            setMade(null);
          }}
          onClose={onClose}
        />
      )}
      {showSent && (
        <>
          <div className="max-h-[26rem] overflow-y-auto">
            <SentList />
          </div>
          <DialogFooter className="sm:justify-start">
            <Button variant="outline" onClick={() => setShowSent(false)}>
              <ArrowLeft />
              Back
            </Button>
          </DialogFooter>
        </>
      )}
    </>
  );
}

const utf8Length = (s: string) => new TextEncoder().encode(s).length;
const kib = (n: number) => `${Math.ceil(n / 1024)} KB`;

function NewSend({
  initial,
  onMade,
  onShowSent,
}: {
  initial: SendInitial | null;
  onMade: (made: Made) => void;
  onShowSent: () => void;
}) {
  const [text, setText] = useState(initial?.value ?? "");
  const [expiresIn, setExpiresIn] = useState<number>(DEFAULT_SEND_EXPIRY);
  const [views, setViews] = useState(1);
  const [passphrase, setPassphrase] = useState("");
  const [withPassphrase, setWithPassphrase] = useState(false);
  const [busy, setBusy] = useState(false);
  const file = initial?.file;
  const payload = file ? sendFileText(file, text) : text;
  const bytes = utf8Length(payload);
  const tooBig = bytes > MAX_SEND_BYTES;

  async function create() {
    setBusy(true);
    try {
      const { stored, fragmentKey } = await createSend(payload, withPassphrase ? { passphrase } : {});
      const { expiresAt } = await uploadSend(stored, expiresIn, views);
      if (initial?.label) rememberSendLabel(stored.id, initial.label);
      onMade({
        link: sendUrl(window.location.origin, stored.id, fragmentKey),
        expiresAt: new Date(expiresAt),
        views,
        passphrase: withPassphrase,
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  // A passphrase asked for and left empty would quietly make an open link.
  const ready = !!text && !tooBig && (!withPassphrase || !!passphrase);
  const expiryLabel = SEND_EXPIRY_OPTIONS.find((o) => o.seconds === expiresIn)?.label ?? "";

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) void create();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Textarea
          id="send-text"
          aria-label={file ? `Contents of ${file}` : initial ? `Value of ${initial.label}` : "Secret"}
          aria-required="true"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={file ? 8 : 4}
          className={cn("font-mono text-xs field-sizing-fixed", file ? "max-h-56" : "max-h-40")}
          placeholder="Paste a password, key or note"
          autoFocus={!initial}
          aria-invalid={tooBig || undefined}
        />
        {file && !tooBig && (
          <span className="text-muted-foreground text-xs">They can copy it or download it as {file}.</span>
        )}
        {tooBig && (
          <span className="text-destructive text-xs" role="alert">
            This is {kib(bytes)}. A link holds up to {kib(MAX_SEND_BYTES)}.
          </span>
        )}
      </div>
      {/* Each choice says itself in full, so it needs no label above it and
          no summary line repeating it. */}
      <div className="flex flex-wrap gap-2">
        <Select value={String(expiresIn)} onValueChange={(v) => setExpiresIn(Number(v))}>
          <SelectTrigger size="sm" aria-label="Expires">
            <SelectValue>{`Expires in ${expiryLabel}`}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {SEND_EXPIRY_OPTIONS.map((o) => (
              <SelectItem key={o.seconds} value={String(o.seconds)}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={String(views)} onValueChange={(v) => setViews(Number(v))}>
          <SelectTrigger size="sm" aria-label="Opens">
            <SelectValue>{opensLabel(views)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {SEND_VIEW_OPTIONS.map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n === 1 ? "Once" : `${n} times`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!withPassphrase && (
          <Button type="button" variant="outline" size="sm" onClick={() => setWithPassphrase(true)}>
            <KeyRound />
            Add passphrase
          </Button>
        )}
      </div>
      {withPassphrase && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="send-passphrase-new" required>
              Passphrase
            </Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground -mr-2"
              onClick={() => {
                setPassphrase("");
                setWithPassphrase(false);
              }}
            >
              Remove
            </Button>
          </div>
          <PasswordInput
            id="send-passphrase-new"
            aria-required="true"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            autoFocus
          />
          <span className="text-muted-foreground text-xs">Send it separately from the link.</span>
        </div>
      )}
      <DialogFooter className="sm:justify-between">
        <Button type="button" variant="ghost" className="text-muted-foreground sm:-ml-2" onClick={onShowSent}>
          <History />
          Sent links
        </Button>
        {/* Primary only once there is something to send; until then it is
            plainly not the next step, rather than a dimmed primary. */}
        <Button type="submit" variant={ready ? "default" : "outline"} loading={busy} disabled={busy || !ready}>
          {busy ? "Encrypting..." : "Create link"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** How many opens a link may allow. */
const SEND_VIEW_OPTIONS = [1, 2, 3, 4, 5] as const;

/** The link, once: copy it, and what it will do. */
function MadeLink({ made, onAnother, onClose }: { made: Made; onAnother: () => void; onClose: () => void }) {
  const [justCopied, setJustCopied] = useState(false);
  // Once it is copied, Done is the next step and takes over as the primary.
  const [everCopied, setEverCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard.writeText(made.link).then(
      () => {
        setEverCopied(true);
        setJustCopied(true);
        window.setTimeout(() => setJustCopied(false), 1500);
      },
      () => toast.error("Could not copy. Select the link and copy it yourself."),
    );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        <Input
          readOnly
          aria-label="Your link"
          value={made.link}
          className="min-w-0 flex-1 font-mono text-xs"
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button variant={everCopied ? "outline" : "default"} onClick={copy} autoFocus>
          {justCopied ? <Check /> : <Copy />}
          {justCopied ? "Copied" : "Copy link"}
        </Button>
      </div>
      <ul className="text-muted-foreground flex flex-col gap-2 text-sm">
        <li className="flex items-start gap-2">
          <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {opensLabel(made.views)}, until {expiryTime(made.expiresAt)}
        </li>
        {made.passphrase && (
          <li className="flex items-start gap-2">
            <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Send them the passphrase separately
          </li>
        )}
      </ul>
      <DialogFooter>
        <Button variant="outline" onClick={onAnother}>
          Send another
        </Button>
        <Button variant={everCopied ? "default" : "outline"} onClick={onClose}>
          Done
        </Button>
      </DialogFooter>
    </div>
  );
}

const STATE_ICON = { waiting: Clock, opened: CheckCheck, expired: Hourglass, revoked: Ban } as const;

function SentList() {
  const [list, setList] = useState<SendSummary[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
  const load = useCallback(
    () =>
      listSends().then((r) => {
        setList(r.sends);
        setNext(r.next);
      }),
    [],
  );
  const start = useCallback(() => {
    setFailed(false);
    void load().catch(() => setFailed(true));
  }, [load]);
  useEffect(start, [start]);

  async function more() {
    if (!next) return;
    setLoadingMore(true);
    try {
      const r = await listSends(next);
      // A send that changed state between pages could come twice; keep one.
      setList((prev) => {
        const seen = new Set((prev ?? []).map((s) => s.id));
        return [...(prev ?? []), ...r.sends.filter((s) => !seen.has(s.id))];
      });
      setNext(r.next);
    } catch (e) {
      fail(e);
    } finally {
      setLoadingMore(false);
    }
  }

  if (failed) {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-sm" role="alert">
        Could not load your sent links.
        <Button size="sm" variant="outline" onClick={start}>
          Try again
        </Button>
      </div>
    );
  }
  if (!list) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading sent links">
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    );
  }
  if (list.length === 0) {
    return (
      <p className="text-muted-foreground py-8 text-center text-sm">
        Nothing sent yet. Links you create show here.
      </p>
    );
  }
  const labels = sendLabels();
  const now = new Date();
  const { waiting, earlier } = splitSent(list);
  // What it was, then what is left of it (its state is the icon, and the
  // section it sits in), and Revoke while it can still open.
  const row = (s: SendSummary) => {
    const Icon = STATE_ICON[s.state];
    const label = labels[s.id] ?? `Secret sent ${agoTime(s.createdAt, now)}`;
    return (
      <li key={s.id} className="flex items-center gap-3 px-3 py-2">
        <Icon
          className={cn("size-4 shrink-0", s.state === "waiting" ? "text-foreground" : "text-muted-foreground")}
          aria-label={s.state[0]!.toUpperCase() + s.state.slice(1)}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className={cn("truncate font-medium", labels[s.id] ? "font-mono text-xs leading-5" : "text-sm")}>{label}</span>
            {s.passphrase && <KeyRound className="text-muted-foreground size-3.5 shrink-0" aria-label="With a passphrase" />}
          </span>
          <span
            className="text-muted-foreground text-xs tabular-nums"
            title={s.state === "waiting" ? `Expires ${expiryTime(new Date(s.expiresAt), now)}` : undefined}
          >
            {sentDetail(s, now)}
          </span>
        </div>
        {s.state === "waiting" && (
          <Button
            size="sm"
            variant="outline"
            aria-label={`Revoke ${label}`}
            onClick={() =>
              void revokeSend(s.id)
                .then(load)
                .then(() => toast.success("Revoked. The link no longer opens."))
                .catch(fail)
            }
          >
            Revoke
          </Button>
        )}
      </li>
    );
  };
  return (
    <div className="flex flex-col gap-4">
      {waiting.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="sent-waiting">
          <h3 id="sent-waiting" className="text-muted-foreground text-xs font-medium">
            Waiting
          </h3>
          <ul className="divide-y rounded-lg border">{waiting.map(row)}</ul>
        </section>
      )}
      {earlier.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="sent-earlier">
          <h3 id="sent-earlier" className="text-muted-foreground text-xs font-medium">
            Earlier
          </h3>
          <ul className="divide-y rounded-lg border">{earlier.map(row)}</ul>
          {next && (
            <Button variant="ghost" size="sm" className="text-muted-foreground self-center" disabled={loadingMore} onClick={() => void more()}>
              {loadingMore ? "Loading..." : "Show more"}
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
