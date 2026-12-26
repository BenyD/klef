import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { workspaceSlug } from "../../../shared/slug.ts";
import { AvatarCropDialog } from "../AvatarCropDialog.tsx";
import { WorkspaceIcon } from "../WorkspaceIcon.tsx";
import {
  discoverIcon,
  resolveIconUrl,
  settleIcon,
} from "../../lib/project-icon.ts";
import type { WorkspaceNode } from "../../../shared/api-types.ts";
import { SettingRow, SettingsSection } from "../settings-layout.tsx";
import { Button } from "../ui/button.tsx";
import { IconButton } from "../ui/icon-button.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import { Label } from "../ui/label.tsx";

export function WorkspaceSection({
  workspace,
  onRename,
  onUpdateIcon,
}: {
  workspace: WorkspaceNode | null;
  onRename: (name: string) => Promise<void>;
  onUpdateIcon: (icon: string | null) => Promise<void>;
}) {
  const [wsName, setWsName] = useState(workspace?.name ?? "");
  const busyRef = useRef(false);
  // The icon picker (paste a link or upload) lives in its own dialog so the
  // settings panel stays a tidy preview + button — no wide field to overflow.
  const [iconOpen, setIconOpen] = useState(false);

  function removeIcon() {
    onUpdateIcon(null)
      .then(() => toast.success("Workspace icon removed"))
      .catch((err: unknown) =>
        toast.error(err instanceof Error ? err.message : String(err)),
      );
  }

  useEffect(() => {
    setWsName(workspace?.name ?? "");
  }, [workspace?.id, workspace?.name]);

  // Auto-save on blur (and Enter); an emptied field just reverts.
  async function save() {
    if (!workspace || busyRef.current) return;
    const trimmed = wsName.trim();
    if (!trimmed) {
      setWsName(workspace.name);
      return;
    }
    if (trimmed === workspace.name) return;
    busyRef.current = true;
    try {
      await onRename(trimmed);
      toast.success("Workspace renamed");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      busyRef.current = false;
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void save();
  }

  return (
    <form onSubmit={submit} className="min-w-0">
      <SettingsSection title="General">
        <SettingRow
          stack
          label="Name"
          // Renaming moves the workspace's address with it.
          hint={
            workspace
              ? `${window.location.host}/${workspaceSlug(workspace.name, workspace.id)}`
              : undefined
          }
          htmlFor="settings-workspace"
          control={
            <Input
              id="settings-workspace"
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              onBlur={() => void save()}
              disabled={!workspace}
              className="h-8 sm:w-56"
            />
          }
        />
        <SettingRow
          label="Icon"
          hint="Shown in the sidebar."
          leading={<WorkspaceIcon workspace={workspace} size="md" className="size-10" />}
          control={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!workspace}
                onClick={() => setIconOpen(true)}
              >
                <Upload />
                {workspace?.icon ? "Change icon" : "Add icon"}
              </Button>
              {workspace?.icon && (
                <IconButton
                  type="button"
                  label="Remove icon"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={removeIcon}
                >
                  <Trash2 />
                </IconButton>
              )}
            </>
          }
        />
      </SettingsSection>
      {workspace && (
        <WorkspaceIconDialog
          open={iconOpen}
          onOpenChange={setIconOpen}
          workspace={workspace}
          onSave={onUpdateIcon}
        />
      )}
    </form>
  );
}

// Pick a workspace icon by pasting a link (site, GitHub, or image URL, resolved
// to a favicon/avatar the same private way projects derive theirs) or uploading
// an image. Kept in its own modal so the settings panel needs only a button.
function WorkspaceIconDialog({
  open,
  onOpenChange,
  workspace,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspace: WorkspaceNode;
  onSave: (icon: string | null) => Promise<void>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [iconInput, setIconInput] = useState("");
  const [iconUpload, setIconUpload] = useState<string | null>(null);
  const [iconDiscovered, setIconDiscovered] = useState<string | null>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const iconGuess =
    iconUpload ?? (iconInput.trim() ? resolveIconUrl(iconInput) : null);
  // What Save commits; falls back to the current icon so the tile still shows.
  const pendingIcon = iconDiscovered ?? iconGuess;
  const preview = pendingIcon ?? workspace.icon ?? null;

  // Reset every time the dialog opens so a prior draft doesn't linger.
  useEffect(() => {
    if (open) {
      setIconInput("");
      setIconUpload(null);
      setIconDiscovered(null);
      setCropSrc(null);
    }
  }, [open]);

  // A /favicon.ico guess is just a convention; many sites only declare icons
  // in their HTML head. Ask the Worker to look once the input settles.
  useEffect(() => {
    setIconDiscovered(null);
    if (!iconGuess?.endsWith("/favicon.ico")) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void discoverIcon(iconGuess.slice(0, -"favicon.ico".length)).then(
        (found) => {
          if (!cancelled && found) setIconDiscovered(found);
        },
      );
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [iconGuess]);

  function onPickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setCropSrc(URL.createObjectURL(file));
  }

  function closeCrop() {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
  }

  async function save() {
    if (!pendingIcon || busy) return;
    setBusy(true);
    try {
      // A fast type-and-save can beat the debounced discovery; settle first
      // so the committed icon matches what the preview would have shown.
      await onSave(await settleIcon(iconGuess, iconDiscovered));
      toast.success("Workspace icon updated");
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Workspace icon</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <WorkspaceIcon
              workspace={{ name: workspace.name, icon: preview }}
              size="md"
            />
            <p className="text-muted-foreground min-w-0 text-sm">
              Paste a link or upload an image.
            </p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="workspace-icon-url">Link</Label>
            <div className="flex min-w-0 items-center gap-2">
              <Input
                id="workspace-icon-url"
                autoFocus
                placeholder="Site, GitHub, or image URL"
                value={iconInput}
                onChange={(e) => {
                  setIconInput(e.target.value);
                  setIconUpload(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void save();
                  }
                }}
              />
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={onPickFile}
              />
              <IconButton
                type="button"
                variant="outline"
                size="icon"
                label="Upload image"
                onClick={() => fileRef.current?.click()}
              >
                <Upload />
              </IconButton>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            loading={busy}
            disabled={!pendingIcon}
            onClick={() => void save()}
          >
            {busy ? "Saving..." : "Save icon"}
          </Button>
        </DialogFooter>
        {cropSrc && (
          <AvatarCropDialog
            key={cropSrc}
            src={cropSrc}
            onCancel={closeCrop}
            onCropped={(dataUrl) => {
              setIconUpload(dataUrl);
              setIconInput("");
              closeCrop();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function DangerZone({
  workspace,
  block,
  onDelete,
}: {
  workspace: WorkspaceNode | null;
  block: string | null;
  onDelete: () => void;
}) {
  return (
    <SettingsSection title="Danger zone" tone="danger">
      <SettingRow
        label="Delete workspace"
        hint={
          !workspace
            ? "No workspace to delete."
            : (block ?? `Includes everything inside "${workspace.name}".`)
        }
        control={
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={!workspace || block !== null}
            onClick={onDelete}
          >
            <Trash2 />
            Delete workspace
          </Button>
        }
      />
    </SettingsSection>
  );
}
