import type { ReactNode } from "react";
import { LogOut } from "lucide-react";
import { KlefMark } from "./KlefMark.tsx";
import { CanvasField } from "./PixelField.tsx";
import { signOutToHome } from "../lib/sign-out.ts";
import { Button } from "./ui/button.tsx";
import { ThemeToggle } from "./ThemeToggle.tsx";

// Centered layout for the post-login, pre-unlock screens (vault setup, unlock).
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="klef-screen klef-canvas bg-sidebar flex min-h-svh flex-col items-center justify-center gap-6 px-4 py-10">
      <CanvasField />
      <div className="absolute top-4 right-4 flex items-center gap-1">
        <ThemeToggle />
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onClick={() => void signOutToHome()}
        >
          <LogOut />
          Sign out
        </Button>
      </div>

      <div className="text-foreground">
        <KlefMark className="size-9" />
        <h1 className="sr-only">Klef</h1>
      </div>

      {children}
    </div>
  );
}
