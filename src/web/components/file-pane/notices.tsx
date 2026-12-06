import { Eraser, Bot } from "lucide-react";
import type { AskLink } from "../../../shared/ask-link.ts";
import { lintEnvText } from "../../lib/env-lint.ts";
import { Button } from "../ui/button.tsx";
import { Callout } from "../ui/callout.tsx";

/**
 * What `klef ask` asked for, above the editor: the key, the agent's reason
 * (its own words, shown as text), and what saving does.
 */
export function AskBanner({ ask }: { ask: AskLink }) {
  return (
    <div
      role="status"
      className="bg-muted-subtle flex shrink-0 items-start gap-2.5 border-b px-4 py-2.5 text-sm"
    >
      <Bot className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p className="text-pretty">
        Your agent asked for{" "}
        {ask.names.map((n, i) => (
          <span key={n}>
            {i > 0 && ", "}
            <code className="font-mono text-xs">{n}</code>
          </span>
        ))}
        {ask.reason ? <span className="text-muted-foreground"> ({ask.reason})</span> : null}.{" "}
        <span className="text-muted-foreground">
          Type {ask.names.length === 1 ? "its value" : "their values"} below, then Save version.
        </span>
      </p>
    </div>
  );
}

export function WhitespaceWarning({
  lint,
  onClean,
}: {
  lint: ReturnType<typeof lintEnvText>;
  onClean: () => void;
}) {
  const n = lint.trailingSpaceLines.length;
  const message =
    n === 1
      ? `Line ${lint.trailingSpaceLines[0]} has a trailing space`
      : `${n} lines have trailing spaces`;

  return (
    // A strip across the editor, not a box inside it.
    <Callout
      tone="warning"
      className="items-center rounded-none border-x-0 border-t-0 px-3 py-1.5"
      action={
        <Button variant="ghost" size="sm" onClick={onClean}>
          <Eraser />
          Clean up
        </Button>
      }
    >
      {message}. Some parsers keep it in the value.
    </Callout>
  );
}
