import { useRef, type UIEvent } from "react";
import { cn } from "../lib/utils.ts";
import { tokenizeEnvLine, type EnvToken } from "../lib/env-syntax.ts";

// Syntax colors: keys cool, string values warm, chrome muted. Chosen apart
// from the diff greens/reds and the env dots so nothing collides.
// Trailing whitespace gets a faint tint, not a warning: it's invisible
// otherwise, parsers disagree on whether it joins the value, and the stored
// text is never trimmed on the user's behalf.
const TOKEN_CLASS: Record<EnvToken["type"], string> = {
  comment: "text-muted-foreground",
  export: "text-syntax-keyword",
  key: "text-syntax-key",
  eq: "text-muted-foreground",
  value: "text-foreground",
  string: "text-syntax-string",
  "trailing-space": "rounded-sm bg-warning/25",
  text: "text-foreground",
};

// Both layers must wrap identically; any divergence misaligns the caret.
const TYPOGRAPHY =
  "py-3 pr-4 pl-12 font-mono text-sm leading-relaxed break-words whitespace-pre-wrap";

/**
 * A highlighted env editor: a real textarea (transparent text, visible caret)
 * over a colorized mirror. Keeps native editing, selection, and undo; the
 * mirror repaints per keystroke and follows the textarea's scroll.
 */
export function EnvCodeEditor({
  value,
  onChange,
  placeholder,
  className,
  readOnly = false,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  /** Selectable and copyable, not editable: a team environment you can only read. */
  readOnly?: boolean;
}) {
  const mirrorRef = useRef<HTMLDivElement>(null);

  function syncScroll(e: UIEvent<HTMLTextAreaElement>) {
    const t = e.currentTarget;
    const mirror = mirrorRef.current;
    if (mirror) {
      mirror.scrollTop = t.scrollTop;
      mirror.scrollLeft = t.scrollLeft;
    }
  }

  return (
    <div
      className={cn(
        "border-input focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30 relative overflow-hidden rounded-md border transition-colors dark:bg-input/30",
        className,
      )}
    >
      <div
        ref={mirrorRef}
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 overflow-hidden",
          TYPOGRAPHY,
        )}
      >
        {value === "" && placeholder ? (
          <span className="text-muted-foreground">{placeholder}</span>
        ) : (
          value.split("\n").map((line, i) => (
            // One block per line, so its number stays beside the first row
            // of a value that wraps.
            <div key={i} className="relative">
              {/* ui-check: allow (decorative, hidden from screen readers) */}
              <span className="text-muted-foreground/60 absolute right-full mr-3 tabular-nums">{i + 1}</span>
              {tokenizeEnvLine(line).map((token, j) => (
                <span key={j} className={TOKEN_CLASS[token.type]}>
                  {token.text}
                </span>
              ))}
              {"\n"}
            </div>
          ))
        )}
      </div>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={syncScroll}
        readOnly={readOnly}
        placeholder={placeholder}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        className={cn(
          "caret-foreground placeholder:text-transparent relative block h-full w-full resize-none bg-transparent text-transparent outline-none",
          TYPOGRAPHY,
        )}
      />
    </div>
  );
}
