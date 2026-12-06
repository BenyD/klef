import { Bot, Copy, Download, Ellipsis, RotateCcw, Send } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { IconButton } from "../ui/icon-button.tsx";

/** The file toolbar's overflow menu. It sits at the end of the bar. */
export function FileMoreMenu({
  loading,
  onCopy,
  onDownload,
  onSend,
  sendDisabled,
  onCopyAgentPrompt,
  onDiscard,
}: {
  loading: boolean;
  onCopy: () => void;
  onDownload: () => void;
  /** Absent for files that can't be sent as a link. */
  onSend?: () => void;
  sendDisabled: boolean;
  onCopyAgentPrompt: () => void;
  /** Present while the draft has unsaved edits. */
  onDiscard?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconButton label="More actions" className="text-muted-foreground">
            <Ellipsis />
          </IconButton>
        }
      />
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuItem onClick={onCopy} disabled={loading}>
          <Copy />
          Copy contents
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onDownload} disabled={loading}>
          <Download />
          Download file
        </DropdownMenuItem>
        {onSend && (
          <DropdownMenuItem onClick={onSend} disabled={loading || sendDisabled}>
            <Send />
            Send as link
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={onCopyAgentPrompt} disabled={loading}>
          <Bot />
          Copy agent prompt
        </DropdownMenuItem>
        {onDiscard && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onDiscard}>
              <RotateCcw />
              Discard changes
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
