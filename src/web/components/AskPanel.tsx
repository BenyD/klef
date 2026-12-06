import { useState } from "react";
import { ArrowUpRight, Bot, CircleCheck, FileText } from "lucide-react";
import type { AskLink } from "../../shared/ask-link.ts";
import { Button } from "./ui/button.tsx";
import { Label } from "./ui/label.tsx";
import { PasswordInput } from "./ui/password-input.tsx";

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
 * What `klef ask` opens: only the keys the agent asked for, who asked and
 * why, and where to get them. The rest of the file stays out of view; the
 * values go into it through the ordinary encrypted save.
 */
export function AskPanel({ ask, fileName, projectName, existing, blocked, onSave, onOpenFile }: Props) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  // Every key saved so far; the form then asks only for the rest.
  const [saved, setSaved] = useState<string[]>([]);
  const names = ask.names.filter((n) => !saved.includes(n));
  const filled = names.filter((n) => (values[n] ?? "").trim() !== "");
  const one = names.length === 1;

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

  if (names.length === 0) {
    return (
      <div className="flex h-full min-h-80 items-start justify-center overflow-y-auto px-4 py-10 sm:py-16">
        <div className="flex w-full max-w-md flex-col items-start gap-4" role="status">
          <CircleCheck className="text-success size-6" aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold">
              {saved.length === 1 ? `${saved[0]} is saved` : `${saved.length} values are saved`}
            </h2>
            <p className="text-muted-foreground text-sm text-pretty">
              Your agent picks {saved.length === 1 ? "it" : "them"} up from the vault and carries on. It never sees{" "}
              {saved.length === 1 ? "the value" : "the values"}.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={onOpenFile}>
            <FileText />
            Open {fileName}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-80 items-start justify-center overflow-y-auto px-4 py-10 sm:py-16">
      <form onSubmit={submit} className="flex w-full max-w-md flex-col gap-6" aria-labelledby="ask-title">
        <div className="flex flex-col gap-3">
          <span className="bg-muted text-muted-foreground flex size-9 items-center justify-center rounded-lg border">
            <Bot className="size-4.5" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <h2 id="ask-title" className="text-base font-semibold text-balance">
              {saved.length > 0
                ? `Your agent still needs ${one ? "1 value" : `${names.length} values`}`
                : `Your agent needs ${one ? "a value" : `${names.length} values`}`}
            </h2>
            <p className="text-muted-foreground text-sm text-pretty">
              {ask.reason ? (
                <>
                  <span className="text-foreground">{ask.reason}</span>.{" "}
                </>
              ) : null}
              {one ? "It goes" : "They go"} into <span className="text-foreground font-mono text-xs">{fileName}</span> in{" "}
              {projectName}. The rest of the file stays hidden.
            </p>
          </div>
          {ask.from && (
            <a
              href={ask.from}
              target="_blank"
              rel="noreferrer noopener"
              className="text-foreground hover:bg-muted focus-ring -mx-1.5 inline-flex w-fit items-center gap-1 rounded-md px-1.5 py-0.5 text-sm font-medium underline-offset-4 transition-interactive hover:underline"
            >
              Get {one ? "it" : "them"} from {new URL(ask.from).hostname}
              <ArrowUpRight className="text-muted-foreground size-3.5" aria-hidden="true" />
            </a>
          )}
        </div>

        <div className="flex flex-col gap-4">
          {saved.length > 0 && (
            <p role="status" className="text-muted-foreground flex items-center gap-1.5 text-sm">
              <CircleCheck className="text-success size-3.5 shrink-0" aria-hidden="true" />
              {saved.join(", ")} {saved.length === 1 ? "is" : "are"} saved.
            </p>
          )}
          {names.map((name, i) => (
            <div key={name} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor={`ask-${name}`} className="font-mono text-xs">
                  {name}
                </Label>
                {existing.has(name) && (
                  <span className="text-muted-foreground text-xs">Has a value, this replaces it</span>
                )}
              </div>
              <PasswordInput
                id={`ask-${name}`}
                aria-label={`Value for ${name}`}
                autoFocus={i === 0}
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
                className="font-mono"
                value={values[name] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))}
                disabled={!!blocked}
              />
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-3">
          {blocked && <p className="text-warning text-sm">{blocked}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={filled.length === 0 || !!blocked} loading={saving}>
              Save to {fileName}
            </Button>
            <Button type="button" variant="ghost" onClick={onOpenFile}>
              Open the whole file
            </Button>
          </div>
          <p className="text-muted-foreground text-xs text-pretty">
            Saved as a new version, encrypted in this browser. Your agent only learns that{" "}
            {one ? "it is" : "they are"} set.
            {!one && " Leave one empty to skip it for now."}
          </p>
        </div>
      </form>
    </div>
  );
}
