import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { authClient } from "../../auth.ts";
import { isStaleSession, staleSessionToast } from "../../lib/stale-session.ts";
import { AvatarCropDialog } from "../AvatarCropDialog.tsx";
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
import { clearDek } from "../../dek-store.ts";
import { SettingRow, SettingsSection } from "../settings-layout.tsx";
import { Avatar, AvatarFallback, AvatarImage } from "../ui/avatar.tsx";
import { Button } from "../ui/button.tsx";
import { IconButton } from "../ui/icon-button.tsx";
import { Input } from "../ui/input.tsx";
import { Label } from "../ui/label.tsx";

export function ProfileSection({
  name,
  email,
  image,
}: {
  name: string;
  email: string;
  image?: string | null;
}) {
  const [displayName, setDisplayName] = useState(name);
  // Either the existing image (Google photo URL) or a fresh upload (data URL).
  const [imageUrl, setImageUrl] = useState(image ?? "");
  const photoFileRef = useRef<HTMLInputElement>(null);
  // Object URL of a freshly picked file, shown in the crop dialog.
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  // Auto-save baseline: what the server currently has, so a blur with no real
  // change (or a session refresh echoing our own write) doesn't re-save.
  const savedRef = useRef({ name, image: image ?? "" });

  useEffect(() => {
    setDisplayName(name);
    setImageUrl(image ?? "");
    savedRef.current = { name, image: image ?? "" };
  }, [name, image]);

  const preview = imageUrl.trim();
  const initial = (displayName.trim() || email).charAt(0).toUpperCase();

  async function persist(nextName: string, nextImage: string) {
    if (
      nextName === savedRef.current.name &&
      nextImage === savedRef.current.image
    ) {
      return;
    }
    const res = await authClient.updateUser({
      name: nextName,
      image: nextImage || null,
    });
    if (res.error) {
      toast.error(res.error.message ?? "Couldn't update profile");
    } else {
      savedRef.current = { name: nextName, image: nextImage };
      toast.success("Profile updated");
    }
  }

  function saveName() {
    const trimmed = displayName.trim();
    // An emptied field just reverts; there's nothing sensible to save.
    if (!trimmed) {
      setDisplayName(savedRef.current.name);
      return;
    }
    void persist(trimmed, preview);
  }

  function onPickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    // An object URL keeps the full-size original out of memory-hungry base64;
    // the cropper reads straight from the blob.
    setCropSrc(URL.createObjectURL(file));
  }

  function closeCrop() {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
  }

  async function onCropped(dataUrl: string) {
    setImageUrl(dataUrl);
    closeCrop();
    await persist(displayName.trim() || savedRef.current.name, dataUrl);
  }

  function removePhoto() {
    setImageUrl("");
    void persist(displayName.trim() || savedRef.current.name, "");
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    saveName();
  }

  return (
    <form onSubmit={submit}>
      <SettingsSection title="Account">
        <SettingRow
          leading={
            <Avatar className="size-10">
              {preview && (
                <AvatarImage src={preview} alt="" referrerPolicy="no-referrer" />
              )}
              <AvatarFallback>{initial}</AvatarFallback>
            </Avatar>
          }
          label={displayName.trim() || email}
          hint={email}
          control={
            <>
              <input
                ref={photoFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void onPickPhoto(e)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => photoFileRef.current?.click()}
              >
                <Upload />
                {preview ? "Replace photo" : "Upload photo"}
              </Button>
              {preview && (
                <IconButton
                  type="button"
                  label="Remove photo"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={removePhoto}
                >
                  <Trash2 />
                </IconButton>
              )}
            </>
          }
        />
        <SettingRow
          stack
          label="Display name"
          hint="Shown in the sidebar and menus."
          htmlFor="settings-name"
          control={
            <Input
              id="settings-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              onBlur={saveName}
              className="h-8 sm:w-56"
            />
          }
        />
      </SettingsSection>
      {cropSrc && (
        <AvatarCropDialog
          key={cropSrc}
          src={cropSrc}
          onCancel={closeCrop}
          onCropped={onCropped}
        />
      )}
    </form>
  );
}

// Account deletion: type-to-confirm, then one server-side DELETE that
// cascades through every table. On success we hard-navigate to the marketing
// page; the full reload drops the vault keys held in memory.
export function DeleteAccountSection({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);

  async function deleteAccount() {
    setBusy(true);
    const res = await authClient.deleteUser();
    if (res.error) {
      setBusy(false);
      if (isStaleSession(res.error)) {
        staleSessionToast("Deleting your account");
      } else {
        toast.error(res.error.message ?? "Couldn't delete account");
      }
      return;
    }
    // The account is gone; don't leave its cached DEK behind in IndexedDB.
    await clearDek();
    window.location.assign("/");
  }

  return (
    <SettingsSection title="Danger zone" tone="danger">
      <SettingRow
        label="Delete account"
        hint="Includes every workspace in it."
        control={
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => setOpen(true)}
          >
            <Trash2 />
            Delete account
          </Button>
        }
      />
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          setOpen(next);
          if (!next) setConfirmText("");
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes your account, workspaces, projects, and
              files. It can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="delete-account-confirm">
              Type "{email}" to confirm
            </Label>
            <Input
              id="delete-account-confirm"
              autoComplete="off"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive-solid"
              loading={busy}
              disabled={
                confirmText.trim().toLowerCase() !== email.toLowerCase()
              }
              onClick={() => void deleteAccount()}
            >
              {busy ? "Deleting..." : "Delete account"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  );
}
