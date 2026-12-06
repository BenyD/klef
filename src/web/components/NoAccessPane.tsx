import { Lock } from "lucide-react";
import type { SelectedFile } from "../vault-types.ts";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty.tsx";

/**
 * A team file in an environment this person has no key for. Opening it shows
 * this in the pane, where they were looking, instead of a toast they could
 * miss: being kept out of production is the system working, not an error.
 */
export function NoAccessPane({ file }: { file: Pick<SelectedFile, "name" | "environment"> }) {
  const where = file.environment ?? file.name;
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <Empty className="max-w-sm">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Lock />
          </EmptyMedia>
          <EmptyTitle>You don't have access to {where}</EmptyTitle>
          <EmptyDescription>
            Its values are encrypted with a key you were not given. Ask a team admin if you need it.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  );
}
