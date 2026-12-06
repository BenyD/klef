import { useCallback, useEffect, useState } from "react";
import { Ban, Check, CheckCheck, Clock, Copy, Eye, FileText, History, Hourglass, KeyRound, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import type { SendSummary } from "../../shared/api-types.ts";
import { createSend, MAX_SEND_BYTES, sendFileText, sendUrl } from "../../shared/send.ts";
import { DEFAULT_SEND_EXPIRY, listSends, revokeSend, SEND_EXPIRY_OPTIONS, uploadSend } from "../sends-api.ts";
import { expiryTime, opensLabel, rememberSendLabel, sendLabels, sentDetail, splitSent, untilTime } from "../lib/sent-list.ts";
import { cn } from "../lib/utils.ts";
import { Button } from "./ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog.tsx";
import { Label } from "./ui/label.tsx";
import { PasswordInput } from "./ui/password-input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select.tsx";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs.tsx";
import { Textarea } from "./ui/textarea.tsx";

/**
 * What to prefill. A value from a file's row has its key as the label; a
 * file (all of it, or the selected rows) also has `file`, its name, which is
 * sent inside the encrypted text so the recipient can download it.
 */
export type SendInitial = { label: string; value: string; file?: string };

// One secret, once, to anyone (docs: Sends). Encrypted here under a key that
// goes only into the link's fragment; the server keeps the ciphertext and
// hands it out once. The Sent tab lists what is waiting, with Revoke.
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Send a secret</DialogTitle>
          <DialogDescription>Encrypted in your browser. Only the link opens it.</DialogDescription>
        </DialogHeader>
        {open && <SendBody initial={initial ?? null} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function SendBody({ initial, onClose }: { initial: SendInitial | null; onClose: () => void }) {
  const [tab, setTab] = useState("new");
  return (
    <Tabs value={tab} onValueChange={setTab} className="gap-3">
      <TabsList className="w-full">
        <TabsTrigger value="new">
          <Plus />
          New
        </TabsTrigger>
        <TabsTrigger value="sent">
          <History />
          Sent
        </TabsTrigger>
      </TabsList>
      {/* Both panels share one grid cell and stay mounted, the inactive one
          invisible, so the dialog is as tall as the taller tab and switching
          never resizes it. Each tab keeps its natural layout: no stretched
          gaps. */}
      {/* Rendered here rather than as Tabs panels: a panel that is not shown
          gets the hidden attribute, which takes it out of layout. */}
      <div className="grid">
        <div
          role="tabpanel"
          aria-label="New"
          inert={tab !== "new"}
          className={cn("col-start-1 row-start-1 flex flex-col", tab !== "new" && "invisible")}
        >
          <NewSend initial={initial} onClose={onClose} />
        </div>
        <div
          role="tabpanel"
          aria-label="Sent"
          inert={tab !== "sent"}
          className={cn("col-start-1 row-start-1 max-h-[26rem] overflow-y-auto", tab !== "sent" && "invisible")}
        >
          {tab === "sent" && <SentList />}
        </div>
      </div>
    </Tabs>
  );
}

const utf8Length = (s: string) => new TextEncoder().encode(s).length;
const kib = (n: number) => `${Math.ceil(n / 1024)} KB`;

function NewSend({ initial, onClose }: { initial: SendInitial | null; onClose: () => void }) {
  const [text, setText] = useState(initial?.value ?? "");
  const [expiresIn, setExpiresIn] = useState<number>(DEFAULT_SEND_EXPIRY);
  const [views, setViews] = useState(1);
  const [passphrase, setPassphrase] = useState("");
  const [withPassphrase, setWithPassphrase] = useState(false);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ link: string; expiresAt: Date; views: number; passphrase: boolean } | null>(null);
  // The summary line's clock: re-read each time a choice changes.
  const until = new Date(Date.now() + expiresIn * 1000);
  const file = initial?.file;
  const payload = file ? sendFileText(file, text) : text;
  const bytes = utf8Length(payload);
  const tooBig = bytes > MAX_SEND_BYTES;

  async function create() {
    setBusy(true);
    try {
      const { stored, fragmentKey } = await createSend(payload, passphrase ? { passphrase } : {});
      const { expiresAt } = await uploadSend(stored, expiresIn, views);
      if (initial?.label) rememberSendLabel(stored.id, initial.label);
      setMade({ link: sendUrl(window.location.origin, stored.id, fragmentKey), expiresAt: new Date(expiresAt), views, passphrase: !!passphrase });
      setText("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (made) {
    return (
      <MadeLink
        made={made}
        onAnother={() => {
          setMade(null);
          setPassphrase("");
          setWithPassphrase(false);
        }}
        onClose={onClose}
      />
    );
  }

  const ready = !!text && !tooBig;
  const expiryLabel = SEND_EXPIRY_OPTIONS.find((o) => o.seconds === expiresIn)?.label ?? "";

  return (
    <form
      className="flex flex-1 flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="send-text" required className="flex items-center gap-1.5">
          {file && <FileText className="text-muted-foreground size-3.5" aria-hidden="true" />}
          {file ? initial!.label : initial ? `Value of ${initial.label}` : "Secret"}
        </Label>
        <Textarea
          id="send-text"
          aria-required="true"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={file ? 6 : 3}
          className={cn("font-mono text-xs field-sizing-fixed", file ? "max-h-56" : "max-h-40")}
          placeholder="Paste a value, a key or a short note"
          autoFocus={!initial}
          aria-invalid={tooBig || undefined}
        />
        {file && !tooBig && (
          <span className="text-muted-foreground text-xs">They can copy it or download it as {file}.</span>
        )}
        {tooBig && (
          <span className="text-destructive text-xs" role="alert">
            This is {kib(bytes)}. A send holds up to {kib(MAX_SEND_BYTES)}.
          </span>
        )}
      </div>
      {/* Two compact choices on one row: they have sensible defaults (a day,
          once) and rarely change, so they don't get two wide rows. */}
      <div className="grid grid-cols-2 gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="send-expiry">Expires</Label>
          <Select value={String(expiresIn)} onValueChange={(v) => setExpiresIn(Number(v))}>
            <SelectTrigger id="send-expiry" className="w-full">
              <SelectValue>{`In ${expiryLabel}`}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {SEND_EXPIRY_OPTIONS.map((o) => (
                <SelectItem key={o.seconds} value={String(o.seconds)}>
                  In {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="send-views">Opens</Label>
          <Select value={String(views)} onValueChange={(v) => setViews(Number(v))}>
            <SelectTrigger id="send-views" className="w-full">
              <SelectValue>{timesLabel(views)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {SEND_VIEW_OPTIONS.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {timesLabel(n)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {/* Optional, so folded away until asked for. */}
      {withPassphrase ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="send-passphrase-new">Passphrase</Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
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
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            autoFocus
          />
          <span className="text-muted-foreground text-xs">Share it another way.</span>
        </div>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground -ml-2 self-start"
          onClick={() => setWithPassphrase(true)}
        >
          <KeyRound />
          Add a passphrase
        </Button>
      )}
      <p id="send-summary" className="text-muted-foreground text-xs" aria-live="polite">
        {opensLabel(views)}, until {expiryTime(until)}
        {passphrase && ", with a passphrase"}
      </p>
      <DialogFooter className="mt-auto">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        {/* Primary only once there is something to send; until then it is
            plainly not the next step, rather than a dimmed primary. */}
        <Button
          type="submit"
          variant={ready ? "default" : "outline"}
          disabled={busy || !ready}
          aria-describedby="send-summary"
        >
          <Send />
          {busy ? "Encrypting..." : "Create link"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** How many opens a link may allow. */
const SEND_VIEW_OPTIONS = [1, 2, 3, 4, 5] as const;

/** "Once", "3 times". */
const timesLabel = (n: number) => (n === 1 ? "Once" : `${n} times`);

/** The link, once: copy it, and what it will do. */
function MadeLink({
  made,
  onAnother,
  onClose,
}: {
  made: { link: string; expiresAt: Date; views: number; passphrase: boolean };
  onAnother: () => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard.writeText(made.link).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      },
      () => toast.error("Could not copy. Select the link and copy it yourself."),
    );
  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="send-link">Your link</Label>
        <textarea
          id="send-link"
          readOnly
          value={made.link}
          rows={2}
          className="bg-muted focus-ring resize-none rounded-md border px-3 py-2 font-mono text-xs break-all"
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button onClick={copy} autoFocus>
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied" : "Copy link"}
        </Button>
      </div>
      <ul className="flex flex-col gap-2 text-sm">
        <li className="flex items-start gap-2">
          <Eye className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {made.views === 1 ? "Opens once, then stops working" : `Opens ${made.views} times, then stops working`}
        </li>
        <li className="flex items-start gap-2">
          <Clock className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            Expires {expiryTime(made.expiresAt)}{" "}
            <span className="text-muted-foreground">({untilTime(made.expiresAt)})</span>
          </span>
        </li>
        {made.passphrase && (
          <li className="flex items-start gap-2">
            <KeyRound className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Needs your passphrase. Tell it to them another way, not with the link.
          </li>
        )}
      </ul>
      <span className="text-muted-foreground text-xs text-pretty">
        Shown only once. Revoke it any time from Sent.
      </span>
      <DialogFooter className="mt-auto">
        <Button variant="outline" onClick={onAnother}>
          Send another
        </Button>
        <Button variant="outline" onClick={onClose}>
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
  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
  const load = useCallback(
    () =>
      listSends().then((r) => {
        setList(r.sends);
        setNext(r.next);
      }),
    [],
  );
  useEffect(() => {
    void load().catch(fail);
  }, [load]);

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

  if (!list) return <p className="text-muted-foreground text-sm">Loading...</p>;
  if (list.length === 0) {
    return (
      <p className="text-muted-foreground flex h-full items-center justify-center text-center text-sm">
        Nothing sent yet. Links you create show here.
      </p>
    );
  }
  const labels = sendLabels();
  const now = new Date();
  const { waiting, earlier } = splitSent(list);
  // One line per link: what it was, then what is left of it (its state is
  // the icon, and the section it sits in), then Revoke while it can open.
  const row = (s: SendSummary) => {
    const Icon = STATE_ICON[s.state];
    const label = labels[s.id] ?? "A secret";
    return (
      <li key={s.id} className="flex min-h-11 items-center gap-3 px-3 py-1.5">
        <Icon
          className={cn("size-4 shrink-0", s.state === "waiting" ? "text-brand" : "text-muted-foreground")}
          aria-label={s.state[0]!.toUpperCase() + s.state.slice(1)}
        />
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className={labels[s.id] ? "truncate font-mono text-xs font-medium" : "truncate text-sm font-medium"}>
            {label}
          </span>
          {s.passphrase && <KeyRound className="text-muted-foreground size-3.5 shrink-0" aria-label="With a passphrase" />}
        </span>
        <span
          className="text-muted-foreground shrink-0 text-xs tabular-nums"
          title={s.state === "waiting" ? `Expires ${expiryTime(new Date(s.expiresAt), now)}` : undefined}
        >
          {sentDetail(s, now)}
        </span>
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
