import { useState } from "react";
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
import { Input } from "../ui/input.tsx";
import { Label } from "../ui/label.tsx";

export type PendingDelete = {
  kind: "workspace" | "project" | "file";
  id: string;
  name: string;
  run: () => Promise<unknown>;
};

export type PendingDiscard = {
  description: string;
  confirmLabel: string;
  run: () => void;
};

/** Deleting a workspace, project or file. Workspaces are type-to-confirm. */
export function DeleteDialog({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: PendingDelete | null;
  onCancel: () => void;
  onConfirm: (pending: PendingDelete) => void;
}) {
  // The typed name must match exactly.
  const [confirmText, setConfirmText] = useState("");
  return (
    <AlertDialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) {
          onCancel();
          setConfirmText("");
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete "{pending?.name}"?</AlertDialogTitle>
          <AlertDialogDescription>
            {pending?.kind === "file"
              ? "This permanently deletes the file and all its saved versions."
              : `This permanently deletes the ${pending?.kind} and everything inside it.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {pending?.kind === "workspace" && (
          <div className="grid gap-2">
            <Label htmlFor="delete-confirm-name">
              Type "{pending.name}" to confirm
            </Label>
            <Input
              id="delete-confirm-name"
              autoComplete="off"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
            />
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive-solid"
            disabled={
              pending?.kind === "workspace" &&
              confirmText.trim() !== pending.name
            }
            onClick={() => {
              setConfirmText("");
              if (pending) onConfirm(pending);
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** One confirmation for every action that would drop dirty drafts. */
export function DiscardDialog({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: PendingDiscard | null;
  onCancel: () => void;
  onConfirm: (pending: PendingDiscard) => void;
}) {
  return (
    <AlertDialog
      open={pending !== null}
      onOpenChange={(open) => !open && onCancel()}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Discard unsaved edits?</AlertDialogTitle>
          <AlertDialogDescription>{pending?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive-solid"
            onClick={() => pending && onConfirm(pending)}
          >
            {pending?.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
