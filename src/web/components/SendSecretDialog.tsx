import { useCallback, useEffect, useRef, useState } from "react";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs.tsx";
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
          <DialogDescription>
            A link that opens in any browser, with no account, until it expires. It is encrypted here, and the key is only
            in the link.
          </DialogDescription>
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
      {/* One height for both tabs, so switching does not resize the dialog. */}
      <TabsContent value="new" className="flex min-h-[25rem] flex-col">
        <NewSend initial={initial} onClose={onClose} />
      </TabsContent>
      <TabsContent value="sent" className="h-[25rem] overflow-y-auto">
        {tab === "sent" && <SentList />}
      </TabsContent>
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
        }}
        onClose={onClose}
      />
    );
  }

  return (
    <form
      className="flex flex-1 flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="send-text" className="flex items-center gap-1.5">
          {file && <FileText className="text-muted-foreground size-3.5" aria-hidden="true" />}
          {file ? initial!.label : initial ? `Value of ${initial.label}` : "Secret"}
        </Label>
        <Textarea
          id="send-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={file ? 6 : 3}
          className={cn("font-mono text-xs field-sizing-fixed", file ? "max-h-56" : "max-h-40")}
          placeholder="Paste a value, a key or a short note"
          autoFocus={!initial}
          aria-invalid={tooBig || undefined}
        />
        {file && !tooBig && (
          <span className="text-muted-foreground text-xs">The recipient can copy it or download it as {file}.</span>
        )}
        {tooBig && (
          <span className="text-destructive text-xs" role="alert">
            This is {kib(bytes)}. A send holds up to {kib(MAX_SEND_BYTES)}.
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label id="send-expiry">Expires after</Label>
        <Choices
          labelledBy="send-expiry"
          value={expiresIn}
          onChange={setExpiresIn}
          className="grid-cols-3 sm:grid-cols-6"
          options={SEND_EXPIRY_OPTIONS.map((o) => ({ value: o.seconds, label: o.label.replace(" minutes", " min") }))}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label id="send-views">Can be opened</Label>
        <Choices
          labelledBy="send-views"
          value={views}
          onChange={setViews}
          className="grid-cols-5"
          options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: n === 1 ? "Once" : `${n} times` }))}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="send-passphrase-new">Passphrase (optional)</Label>
        <PasswordInput id="send-passphrase-new" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
        <span className="text-muted-foreground text-xs">Then a stolen link alone is not enough. Share it another way.</span>
      </div>
      <div className="mt-auto flex flex-col gap-2">
        <p className="text-muted-foreground flex items-center gap-1.5 text-xs" aria-live="polite">
          <Clock className="size-3.5 shrink-0" aria-hidden="true" />
          {opensLabel(views)}, until {expiryTime(until)}
          {passphrase && ", with a passphrase"}
        </p>
        <Button type="submit" disabled={busy || !text || tooBig}>
          <Send />
          {busy ? "Encrypting…" : "Create link"}
        </Button>
      </div>
    </form>
  );
}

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
        Klef shows this link only once and never keeps its key. Revoke it any time from Sent.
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

/**
 * A row of mutually exclusive choices (a radio group drawn as a segmented
 * control). Arrow keys move the choice, skipping disabled ones.
 */
function Choices<T extends number>({
  labelledBy,
  value,
  onChange,
  options,
  className,
}: {
  labelledBy: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; disabled?: boolean }[];
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (from: number, step: number) => {
    for (let i = 1; i <= options.length; i++) {
      const next = (from + step * i + options.length) % options.length;
      if (!options[next]!.disabled) {
        onChange(options[next]!.value);
        refs.current[next]?.focus();
        return;
      }
    }
  };
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className={cn("bg-muted grid gap-[3px] rounded-lg p-[3px]", className)}>
      {options.map((o, i) => {
        const checked = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            disabled={o.disabled}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                e.preventDefault();
                move(i, 1);
              } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                e.preventDefault();
                move(i, -1);
              }
            }}
            className="text-muted-foreground hover:text-foreground focus-ring-inset transition-interactive aria-checked:bg-background aria-checked:text-foreground dark:aria-checked:border-input dark:aria-checked:bg-input/30 h-7 rounded-md border border-transparent px-1 text-sm font-medium whitespace-nowrap aria-checked:shadow-sm disabled:pointer-events-none disabled:opacity-40"
          >
            {o.label}
          </button>
        );
      })}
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
      <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-1 text-center text-sm">
        <Send className="mb-1 size-5" />
        <span className="text-foreground font-medium">Nothing sent yet</span>
        <span className="text-xs">Links you create show here until they are opened or expire.</span>
      </div>
    );
  }
  const labels = sendLabels();
  const now = new Date();
  const { waiting, earlier } = splitSent(list);
  const row = (s: SendSummary) => {
    const Icon = STATE_ICON[s.state];
    return (
      <li key={s.id} className="flex items-center gap-3 px-3 py-2.5">
        <Icon
          className={cn("size-4 shrink-0", s.state === "waiting" ? "text-primary" : "text-muted-foreground")}
          aria-label={s.state[0]!.toUpperCase() + s.state.slice(1)}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-1.5 text-sm">
            <span className={labels[s.id] ? "truncate font-mono text-xs font-medium" : "truncate font-medium"}>
              {labels[s.id] ?? "A secret"}
            </span>
            {s.passphrase && <KeyRound className="text-muted-foreground size-3.5 shrink-0" aria-label="With a passphrase" />}
          </span>
          <span
            className="text-muted-foreground truncate text-xs"
            title={s.state === "waiting" ? `Expires ${expiryTime(new Date(s.expiresAt), now)}` : undefined}
          >
            {sentDetail(s, now)}
          </span>
        </span>
        {s.state === "waiting" && (
          <Button
            size="sm"
            variant="outline"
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
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">
            Waiting <span className="text-muted-foreground font-normal tabular-nums">{waiting.length}</span>
          </h3>
          <ul className="divide-y rounded-lg border">{waiting.map(row)}</ul>
        </section>
      )}
      {earlier.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Earlier</h3>
          <ul className="divide-y rounded-lg border">{earlier.map(row)}</ul>
          {next && (
            <Button variant="ghost" size="sm" className="text-muted-foreground self-center" disabled={loadingMore} onClick={() => void more()}>
              {loadingMore ? "Loading…" : "Show more"}
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
