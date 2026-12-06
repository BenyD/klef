import { useState } from "react";
import { Check, Copy } from "lucide-react";

// Shared by the marketing pages, such as the landing page's setup command.
// Styled by .m-cmd-copy in marketing.css.

/** A copy glyph that turns into a check for two seconds once the copy lands. */
/** `attr` tags the button for analytics (PostHog autocapture reads data-attr). */
export function CopyButton({ text, label, attr }: { text: string; label: string; attr?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the command is selectable text right there.
    }
  }
  return (
    // ui-check: allow (marketing.css draws focus: .marketing :focus-visible)
    <button
      type="button"
      className="m-cmd-copy"
      onClick={() => void copy()}
      aria-label={copied ? "Copied" : label}
      data-copied={copied || undefined}
      data-attr={attr}
    >
      <span key={copied ? "check" : "copy"} className="m-copy-glyph">
        {copied ? <Check /> : <Copy />}
      </span>
    </button>
  );
}
