import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, CircleCheck, FileText, LockKeyhole } from "lucide-react";
import type { AskLink } from "../../shared/ask-link.ts";
import { Button } from "./ui/button.tsx";
import { Card, CardContent, CardFooter } from "./ui/card.tsx";
import { Label } from "./ui/label.tsx";
import { PasswordInput } from "./ui/password-input.tsx";
import { PageTitle } from "./ui/page-title.tsx";

interface Props {
  ask: AskLink;
  fileName: string;
  projectName: string;
  /** Asked-for keys that already have a value in the saved file. */
  existing: ReadonlySet<string>;
  /** Why saving can't happen here (read only, no key, unsaved edits), or null. */
  blocked: string | null;
  /** Save the typed values into the file; resolves once the version is saved. */
  onSave: (values: Record<string, string>) => Promise<void>;
  /** Leave the request for the whole file. */
  onOpenFile: () => void;
}

/**
 * What `klef ask` opens: why the agent asked, then one card with the file the
 * values go into, a field per key and Save. A saved key stays in the card as
 * a ticked row in its place. The rest of the file stays out of
 * view; the values go into it through the ordinary encrypted save.
 */
export function AskPanel({ ask, fileName, projectName, existing, blocked, onSave, onOpenFile }: Props) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  // Every key saved so far; the form then asks only for the rest.
  const [saved, setSaved] = useState<string[]>([]);
  const names = ask.names.filter((n) => !saved.includes(n));
  const filled = names.filter((n) => (values[n] ?? "").trim() !== "");
  const one = names.length === 1;
  const done = names.length === 0;
  const several = ask.names.length > 1;
  const title = done
    ? several
      ? `${saved.length} values are saved`
      : `${saved[0]} is saved`
    : `Your agent ${saved.length > 0 ? "still " : ""}needs ${one ? (saved.length > 0 ? "1 value" : "a value") : `${names.length} values`}`;

  // After a partial save, carry on typing in the first key still missing.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (saved.length > 0) formRef.current?.querySelector("input")?.focus();
  }, [saved]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (filled.length === 0 || blocked || saving) return;
    setSaving(true);
    try {
      await onSave(Object.fromEntries(filled.map((n) => [n, values[n]!])));
      setSaved((s) => [...s, ...filled]);
      setValues({});
    } catch {
      // onSave says what went wrong; the values stay typed for another try.
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex h-full min-h-80 items-start justify-center overflow-y-auto px-4 py-10 sm:py-16">
      <form ref={formRef} onSubmit={submit} className="flex w-full max-w-lg flex-col gap-6" aria-labelledby="ask-title">
        <div className="flex flex-col gap-1" role={saved.length > 0 ? "status" : undefined}>
          <PageTitle as="h2" id="ask-title" className="wrap-anywhere">
            {title}
          </PageTitle>
          {done ? (
            <p className="text-muted-foreground text-sm text-pretty">
              Your agent carries on from here. It never sees {several ? "the values" : "the value"}.
            </p>
          ) : (
            ask.reason && <p className="text-muted-foreground text-sm text-pretty wrap-anywhere">{ask.reason}</p>
          )}
        </div>

        <Card className="gap-0 py-0">
          <div className="flex min-h-11 items-center gap-2 border-b py-2 pr-2 pl-4">
            <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
            <p className="flex min-w-0 flex-1 items-baseline gap-1.5">
              <span className="text-muted-foreground min-w-0 truncate">{projectName}</span>
              <span className="text-muted-foreground" aria-hidden="true">
                /
              </span>
              <span className="max-w-3/4 shrink-0 truncate font-mono text-xs">{fileName}</span>
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={onOpenFile}>
              Open file
            </Button>
          </div>

          <CardContent className="flex flex-col gap-4 py-4">
            {ask.names.map((name) =>
              saved.includes(name) ? (
                <div key={name} className="flex items-center gap-2">
                  <CircleCheck className="text-success size-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 font-mono text-xs wrap-anywhere">{name}</span>
                  <span className="text-muted-foreground text-xs">Saved</span>
                </div>
              ) : (
                <div key={name} className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <Label htmlFor={`ask-${name}`} className="min-w-0 font-mono text-xs wrap-anywhere">
                      {name}
                    </Label>
                    {existing.has(name) && (
                      <span className="text-muted-foreground text-xs">Replaces the current value</span>
                    )}
                  </div>
                  <PasswordInput
                    id={`ask-${name}`}
                    aria-label={`Value for ${name}`}
                    autoFocus={name === names[0]}
                    autoComplete="off"
                    spellCheck={false}
                    autoCapitalize="off"
                    placeholder="Paste the value"
                    className="font-mono"
                    value={values[name] ?? ""}
                    onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))}
                    disabled={!!blocked}
                  />
                </div>
              ),
            )}
            {ask.from && !done && (
              <a
                href={ask.from}
                target="_blank"
                rel="noreferrer noopener"
                className="text-muted-foreground hover:text-foreground focus-ring inline-flex w-fit max-w-full items-center gap-1 rounded-md text-sm font-medium transition-interactive"
              >
                <span className="truncate">
                  Get {one ? "it" : "them"} from {new URL(ask.from).hostname}
                </span>
                <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
              </a>
            )}
          </CardContent>

          {!done && (
            <CardFooter className="justify-between gap-4 py-3">
              <p className="text-muted-foreground flex min-w-0 items-start gap-2 text-xs text-pretty">
                {!blocked && <LockKeyhole className="mt-px size-3.5 shrink-0" aria-hidden="true" />}
                {blocked ??
                  (one
                    ? "Encrypted in this browser. Your agent never sees it."
                    : "Encrypted in this browser. Leave one empty to skip it.")}
              </p>
              <Button type="submit" disabled={filled.length === 0 || !!blocked} loading={saving}>
                {filled.length > 1 ? `Save ${filled.length} values` : "Save value"}
              </Button>
            </CardFooter>
          )}
        </Card>
      </form>
    </div>
  );
}
