import { Link, useLocation } from "react-router";
import { BookOpen, House } from "lucide-react";
import { KlefMark } from "./KlefMark.tsx";
import { CanvasField } from "./PixelField.tsx";
import { ThemeToggle } from "./ThemeToggle.tsx";
import { buttonVariants } from "./ui/button.tsx";
import { Card } from "./ui/card.tsx";

/**
 * Catch-all route: anything that isn't a page or a workspace URL. The same
 * canvas, field and card as sign-in, so a wrong address still feels like
 * Klef. It says which address missed (a typo is the usual cause) and offers
 * the two places people were most likely heading.
 */
export function NotFound() {
  const { pathname } = useLocation();
  return (
    <main className="klef-screen klef-canvas bg-sidebar flex min-h-svh flex-col items-center justify-center gap-6 px-4 py-10">
      <CanvasField />
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>

      <div className="text-foreground">
        <KlefMark className="size-9" />
      </div>

      <Card className="w-full max-w-sm items-center gap-5 px-6 py-8 text-center">
        <div className="flex flex-col gap-1.5">
          <p
            className="text-muted-foreground font-mono text-xs tracking-wordmark"
            aria-hidden="true"
          >
            404
          </p>
          <h1 className="text-xl font-semibold">Page not found</h1>
          <p className="text-muted-foreground text-sm text-pretty">
            There's nothing at{" "}
            <span className="text-foreground font-mono text-xs break-all">
              {pathname}
            </span>
            . Check the address, or head somewhere useful.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:flex-row">
          <Link to="/app" className={buttonVariants({ className: "flex-1" })}>
            <House />
            Go to your vault
          </Link>
          <a
            href="/docs/"
            className={buttonVariants({ variant: "outline", className: "flex-1" })}
          >
            <BookOpen />
            Read the docs
          </a>
        </div>
      </Card>

      <Link
        to="/"
        className="text-muted-foreground hover:text-foreground focus-ring rounded-sm text-xs underline-offset-4 transition-interactive hover:underline"
      >
        Back to klef.sh
      </Link>
    </main>
  );
}
