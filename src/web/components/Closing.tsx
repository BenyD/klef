import { Link } from "react-router";
import { ArrowRight, BookOpen } from "lucide-react";
import { PixelField } from "./PixelField.tsx";
import { CopyButton } from "./CopyButton.tsx";
import { Reveal } from "./Reveal.tsx";

// The closing section the landing page and /compare end on, and the copy
// button it shares with the landing hero.

export const SETUP = "npx @klefsh/cli setup";

/** The page's last word: the setup command, large and copyable. */
export function Closing() {
  return (
    <section className="m-section m-closing" id="start" aria-labelledby="closing-title">
      <div className="m-grid" aria-hidden="true">
        <PixelField className="m-closing-field" cell={32} cols={34} rows={14} count={48} seed={29} />
      </div>
      <Reveal className="m-wrap m-closing-inner">
        <h2 id="closing-title" className="m-h2">
          Starting with Klef is simple, fast, and free.
        </h2>
        <p className="m-lede">
          Sign in, set a passphrase, and run one command in a repo. The
          server never sees what is in your files. Klef is open source, so
          you can also{" "}
          <a href="/docs/guides/self-hosting/">self-host it on your own Cloudflare account</a>.
        </p>
        <span className="m-closing-cmd">
          <span className="t-prompt" aria-hidden="true">
            $
          </span>
          <code>{SETUP}</code>
          <CopyButton text={SETUP} label="Copy the setup command" attr="copy-setup" />
        </span>
        <div className="m-closing-links">
          <Link to="/auth" data-attr="cta-get-started" className="m-btn m-btn-ink">
            Get started free
            <ArrowRight className="m-arrow" />
          </Link>
          <Link to="/docs/quickstart/" className="m-btn m-btn-line">
            <BookOpen />
            Read the quickstart
          </Link>
        </div>
      </Reveal>
    </section>
  );
}

// The copy glyph lives in CopyButton.tsx, shared with /contact.
export { CopyButton };
