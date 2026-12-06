import { Component, useState, type ErrorInfo, type ReactNode } from "react";
import { Check, Copy, RotateCcw, TriangleAlert } from "lucide-react";
import { KlefMark } from "./KlefMark.tsx";
import { CanvasField } from "./PixelField.tsx";
import { Button } from "./ui/button.tsx";
import { reportError } from "../lib/telemetry.ts";

interface ErrorBoundaryState {
  error: Error | null;
  /** Correlation id shown to the user and attached to telemetry. */
  digest: string | null;
  /** React component stack of the crash; rendered on screen in dev only. */
  componentStack: string | null;
}

/**
 * Last-resort catch for render crashes (the SPA equivalent of Next's
 * error.tsx): shows a recoverable screen instead of a blank page. Uses plain
 * anchors, not router links, so it still works if routing itself broke.
 */
export class ErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    error: null,
    digest: null,
    componentStack: null,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Boundary-caught errors never reach window.onerror, so the error
    // tracker is called from here. The digest correlates what the user sees
    // with the captured event.
    const digest = crypto.randomUUID().slice(0, 8);
    reportError(error, { digest });
    this.setState({ digest, componentStack: info.componentStack ?? null });
    console.error(`[${digest}]`, error, info.componentStack ?? "");
  }

  render() {
    if (this.state.error) {
      return (
        <ErrorScreen
          error={this.state.error}
          digest={this.state.digest}
          componentStack={this.state.componentStack}
          onRetry={() =>
            this.setState({ error: null, digest: null, componentStack: null })
          }
        />
      );
    }
    return this.props.children;
  }
}

// In production the raw error stays in the console only (with the digest);
// on screen it would just be noise, and it can reference user data. In dev
// the full stack is rendered inline so crashes are debuggable at a glance.
//
// Same canvas and card as sign-in, but nothing here may lean on the router
// or a provider that could be what broke: plain anchors and local state only.
function ErrorScreen({
  error,
  digest,
  componentStack,
  onRetry,
}: {
  error: Error;
  digest: string | null;
  componentStack: string | null;
  onRetry: () => void;
}) {
  const [copied, setCopied] = useState(false);

  function copyDigest() {
    if (!digest) return;
    void navigator.clipboard?.writeText(digest).then(() => setCopied(true));
  }

  return (
    <main className="klef-screen klef-canvas bg-sidebar flex min-h-svh flex-col items-center justify-center gap-6 px-4 py-10">
      <CanvasField />

      <div className="text-foreground">
        <KlefMark className="size-9" />
      </div>

      <div className="bg-card text-card-foreground shadow-raised ring-foreground/10 flex w-full max-w-sm flex-col items-center gap-5 rounded-xl px-6 py-8 text-center ring-1">
        <div className="bg-destructive/10 text-destructive flex size-10 items-center justify-center rounded-full">
          <TriangleAlert className="size-5" aria-hidden="true" />
        </div>
        <div className="flex flex-col gap-1.5">
          <h1 className="text-xl font-semibold">Something went wrong</h1>
          <p className="text-muted-foreground text-sm text-pretty">
            This page crashed. Your vault is safe: nothing was sent or changed.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:flex-row-reverse">
          <Button className="flex-1" onClick={onRetry}>
            <RotateCcw />
            Try again
          </Button>
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => window.location.reload()}
          >
            Reload page
          </Button>
        </div>
        {digest && (
          <button
            type="button"
            onClick={copyDigest}
            title="Copy, to include if you report this"
            className="text-muted-foreground hover:text-foreground focus-ring flex items-center gap-1.5 rounded-sm font-mono text-xs transition-interactive"
          >
            {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
            {copied ? "Copied" : `Error ${digest}`}
          </button>
        )}
      </div>

      <a
        href="/app"
        className="text-muted-foreground hover:text-foreground focus-ring rounded-sm text-xs underline-offset-4 transition-interactive hover:underline"
      >
        Back to your vault
      </a>

      {/* Development only, and folded: the stack is for whoever is
          building, one click away instead of filling the screen. */}
      {import.meta.env.DEV && (
        <details className="w-full max-w-2xl text-left">
          <summary className="text-muted-foreground hover:text-foreground mx-auto w-fit cursor-pointer text-xs transition-interactive">
            Error details (development only)
          </summary>
        <pre className="bg-card mt-3 max-h-80 overflow-auto rounded-lg border p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
          {error.stack ?? `${error.name}: ${error.message}`}
          {componentStack && (
            <span className="text-muted-foreground">
              {"\n\nComponent stack:"}
              {componentStack}
            </span>
          )}
        </pre>
        </details>
      )}
    </main>
  );
}
