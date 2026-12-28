import type { ReactNode } from "react";
import { RotateCcw, Save } from "lucide-react";
import type { DiffOp } from "../../../shared/diff.ts";
import { Button } from "../ui/button.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Label } from "../ui/label.tsx";
import { DiffList } from "./DiffList.tsx";

/** Save confirmation: the last look before a version is written. */
export function SaveReviewDialog({
  open,
  onOpenChange,
  fileName,
  stats,
  ops,
  note,
  skipFuture,
  onSkipFutureChange,
  saving,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fileName: string;
  stats: ReactNode;
  ops: DiffOp[];
  note: string | null;
  skipFuture: boolean;
  onSkipFutureChange: (skip: boolean) => void;
  saving: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Review changes</DialogTitle>
          <DialogDescription className="font-mono text-xs">
            {fileName} {stats}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[65vh] min-h-40 overflow-y-auto rounded-lg border">
          <DiffList ops={ops} note={note} />
        </div>
        <DialogFooter className="items-center gap-3 sm:justify-between">
          <div className="flex items-center gap-2">
            <Checkbox
              id="skip-save-review"
              checked={skipFuture}
              onCheckedChange={(checked) => onSkipFutureChange(checked === true)}
            />
            <Label
              htmlFor="skip-save-review"
              className="text-muted-foreground text-xs font-normal"
            >
              Don't show this again
            </Label>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={onConfirm} loading={saving}>
              <Save />
              Save version
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Load warning: only when unsaved edits would be replaced. */
export function LoadVersionDialog({
  open,
  onCancel,
  fileName,
  skipFuture,
  onSkipFutureChange,
  onConfirm,
}: {
  open: boolean;
  onCancel: () => void;
  fileName: string;
  skipFuture: boolean;
  onSkipFutureChange: (skip: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Replace unsaved edits?</AlertDialogTitle>
          <AlertDialogDescription>
            This replaces your unsaved edits to{" "}
            <span className="font-mono text-xs">{fileName}</span>. The saved
            version stays as it is.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="items-center gap-3 sm:justify-between">
          <div className="flex items-center gap-2">
            <Checkbox
              id="skip-load-warning"
              checked={skipFuture}
              onCheckedChange={(checked) => onSkipFutureChange(checked === true)}
            />
            <Label
              htmlFor="skip-load-warning"
              className="text-muted-foreground text-xs font-normal"
            >
              Don't show this again
            </Label>
          </div>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onConfirm}>
              <RotateCcw />
              Load version
            </AlertDialogAction>
          </div>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
