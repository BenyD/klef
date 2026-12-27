import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { Image as ImageIcon, Link2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/utils.ts";
import {
  discoverIcon,
  fileToDataUrl,
  fileToIconDataUrl,
  resolveIconUrl,
  settleIcon,
  nameFromLink,
} from "../../lib/project-icon.ts";
import type { Framework } from "../../../shared/api-types.ts";
import {
  FRAMEWORK_LABELS,
  STACK_GROUPS,
  type NameSuggestion,
} from "../../lib/env-file-names.ts";
import { envLabel } from "../../lib/env-meta.ts";
import { environmentFromName } from "../../../shared/env-from-name.ts";
import { FrameworkIcon } from "../FrameworkIcon.tsx";
import { AvatarCropDialog } from "../AvatarCropDialog.tsx";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "../ui/input-group.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip.tsx";
import { Label } from "../ui/label.tsx";
import { Segmented, SegmentedItem } from "../ui/segmented.tsx";
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
} from "../ui/combobox.tsx";

type FrameworkItem = { value: Framework; label: string };
type StackGroup = { value: string; items: FrameworkItem[] };
// Clearing happens via the ✕ in the search field, not a "None" row.
const STACK_GROUP_ITEMS: StackGroup[] = STACK_GROUPS.map((g) => ({
  value: g.label,
  items: g.stacks.map((f) => ({ value: f, label: FRAMEWORK_LABELS[f] })),
}));
const ALL_STACK_ITEMS = STACK_GROUP_ITEMS.flatMap((g) => g.items);
export type DialogFields = {
  name: string;
  framework: Framework | null;
  icon: string | null;
};
export type NameDialog = {
  title: string;
  label: string;
  initial: string;
  /** When set, the dialog also shows a framework picker (projects only). */
  withFramework?: { initial: Framework | null };
  /**
   * When set, the dialog also shows the icon field (projects, workspaces).
   * `fromLink` adds a Link field that fills in the name and icon: a project
   * usually has a site or a repo, a workspace or team does not.
   */
  withIcon?: { initial: string | null; fromLink?: boolean };
  /** The submit button's label; defaults to one derived from the title. */
  action?: string;
  /**
   * One-click names (files only), already tuned to the project's stack and
   * without names it has. The first fills the field.
   */
  suggestNames?: NameSuggestion[];
  /** Names already taken: typing one is refused before the round trip. */
  taken?: string[];
  submit: (fields: DialogFields) => Promise<void>;
};

// The grouped stack picker, shared by the project dialogs and the new-file
// dialog's inline stack hint.
function StackCombobox({
  value,
  onChange,
}: {
  value: Framework | null;
  onChange: (framework: Framework | null) => void;
}) {
  return (
    <Combobox
      items={STACK_GROUP_ITEMS}
      value={value ? (ALL_STACK_ITEMS.find((i) => i.value === value) ?? null) : null}
      onValueChange={(item: FrameworkItem | null) =>
        onChange(item?.value ?? null)
      }
      itemToStringLabel={(item: FrameworkItem) => item.label}
    >
      <ComboboxTrigger
        render={
          <Button
            variant="outline"
            className="w-full justify-between font-normal"
          />
        }
      >
        <span className="flex items-center gap-2">
          {value && (
            <FrameworkIcon framework={value} className="text-muted-foreground" />
          )}
          {value ? (
            FRAMEWORK_LABELS[value]
          ) : (
            <span className="text-muted-foreground">Select a stack</span>
          )}
        </span>
      </ComboboxTrigger>
      <ComboboxContent>
        <ComboboxInput
          placeholder="Search stacks..."
          showTrigger={false}
          showClear
        />
        <ComboboxEmpty>No matches.</ComboboxEmpty>
        {/* Capped height so the popup fits below the trigger instead of
            flipping above the dialog; pt-0 keeps scrolled rows clipping flush
            under the search divider instead of peeking through the top
            padding. */}
        <ComboboxList className="max-h-56 pt-0">
          {(group: StackGroup) => (
            <ComboboxGroup key={group.value} items={group.items}>
              <ComboboxLabel>{group.value}</ComboboxLabel>
              <ComboboxCollection>
                {(item: FrameworkItem) => (
                  <ComboboxItem key={item.value} value={item}>
                    <FrameworkIcon
                      framework={item.value}
                      className="text-muted-foreground"
                    />
                    {item.label}
                  </ComboboxItem>
                )}
              </ComboboxCollection>
            </ComboboxGroup>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

// "New file" creates a file, so its button says so; edits and renames save.
function submitLabel(title: string | undefined): string {
  return title?.startsWith("New ")
    ? `Create ${title.slice(4).toLowerCase()}`
    : "Save";
}

export function NameDialogView({
  dialog,
  onClose,
}: {
  dialog: NameDialog | null;
  onClose: () => void;
}): ReactNode {
  const [value, setValue] = useState("");
  // A name read from the link fills the field until the user types one.
  const [nameDirty, setNameDirty] = useState(false);
  const [framework, setFramework] = useState<Framework | null>(null);
  // Icon: either a pasted URL (resolved to a favicon/avatar) or an upload.
  const [iconInput, setIconInput] = useState("");
  const [iconUpload, setIconUpload] = useState<string | null>(null);
  const [iconDiscovered, setIconDiscovered] = useState<string | null>(null);
  // A freshly picked raster image awaiting its crop.
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const iconFileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const iconGuess = iconUpload ?? (iconInput ? resolveIconUrl(iconInput) : null);
  const icon = iconDiscovered ?? iconGuess;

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

  useEffect(() => {
    setFramework(dialog?.withFramework?.initial ?? null);
    setValue(dialog?.initial || (dialog?.suggestNames?.[0]?.name ?? ""));
    setNameDirty(Boolean(dialog?.initial));
    const initialIcon = dialog?.withIcon?.initial ?? null;
    if (initialIcon?.startsWith("data:")) {
      setIconUpload(initialIcon);
      setIconInput("");
    } else {
      setIconUpload(null);
      setIconInput(initialIcon ?? "");
    }
    setCropSrc(null);
  }, [dialog]);

  const trimmed = value.trim();
  const duplicate = Boolean(dialog?.taken?.includes(trimmed));
  // Files only: the environment the typed name implies, so picking a name
  // also says what it is for.
  const impliedEnv = dialog?.suggestNames ? environmentFromName(trimmed) : null;

  // Uploads go through the same square-crop dialog as the profile picture;
  // small SVGs skip it (cropping would rasterize them for nothing).
  async function onPickIconFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (file.type === "image/svg+xml") {
        setIconUpload(await fileToIconDataUrl(file));
        setIconInput("");
      } else {
        setCropSrc(await fileToDataUrl(file));
      }
    } catch {
      toast.error("Couldn't read that image.");
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const name = value.trim();
    if (!name || !dialog || duplicate) return;
    setBusy(true);
    try {
      // A fast type-and-save can beat the debounced discovery; settle first
      // so the committed icon matches what the preview would have shown.
      await dialog.submit({
        name,
        framework,
        icon: await settleIcon(iconGuess, iconDiscovered),
      });
      onClose();
    } catch (err) {
      // Refused (a name the server will not take) or offline: stay open.
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={dialog !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{dialog?.title}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          {/* Projects start from a link: the icon and, until the user types
              one, the name are read from it. */}
          {dialog?.withIcon?.fromLink && (
            <div className="grid gap-2">
              <Label htmlFor="project-link">Link</Label>
              <InputGroup>
                <InputGroupAddon>
                  <Link2 className="size-4" />
                </InputGroupAddon>
                <InputGroupInput
                  id="project-link"
                  autoFocus={!dialog.initial}
                  placeholder="Site or GitHub repo"
                  inputMode="url"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={iconInput}
                  onChange={(e) => {
                    const link = e.target.value;
                    setIconInput(link);
                    setIconUpload(null);
                    const guess = nameFromLink(link);
                    if (!nameDirty && guess) setValue(guess);
                  }}
                />
              </InputGroup>
              <p className="text-muted-foreground text-xs">
                Fills in the name and icon for you.
              </p>
            </div>
          )}
          <div className="grid gap-2">
            {/* Marked only beside other fields; alone it goes without saying. */}
            <Label htmlFor="name-dialog" required={Boolean(dialog?.withIcon?.fromLink)}>
              {dialog?.label}
            </Label>
            <div className="flex items-center gap-2">
              {dialog?.withIcon && (
                <>
                  <input
                    ref={iconFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void onPickIconFile(e)}
                  />
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          aria-label="Change icon"
                          onClick={() => iconFileRef.current?.click()}
                          className="group/icon focus-ring relative shrink-0 rounded-md"
                        />
                      }
                    >
                      <DialogIconPreview icon={icon} />
                      {/* Always visible, so the tile reads as editable even
                          while it is still the placeholder. */}
                      <span className="bg-background text-muted-foreground group-hover/icon:text-foreground absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full border shadow-raised transition-[color]">
                        <Pencil className="size-2.5" />
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>Upload your own icon</TooltipContent>
                  </Tooltip>
                </>
              )}
              <Input
                id="name-dialog"
                autoFocus={!dialog?.withIcon?.fromLink || Boolean(dialog?.initial)}
                spellCheck={false}
                autoComplete="off"
                aria-required="true"
                aria-invalid={duplicate || undefined}
                aria-describedby={
                  dialog?.suggestNames ? "name-dialog-hint" : undefined
                }
                className={cn(dialog?.suggestNames && "font-mono")}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  setNameDirty(true);
                }}
              />
            </div>
            {iconUpload && (
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground focus-ring self-start rounded-sm text-xs underline underline-offset-2"
                onClick={() => setIconUpload(null)}
              >
                Remove uploaded icon
              </button>
            )}
            {dialog?.suggestNames && (
              <p
                id="name-dialog-hint"
                className={cn(
                  "min-h-4 text-xs",
                  duplicate ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {duplicate
                  ? "This project already has a file with that name."
                  : impliedEnv
                    ? `${envLabel(impliedEnv)} environment, from the name.`
                    : "No environment. Set one later from the file's menu."}
              </p>
            )}
            {dialog?.suggestNames && dialog.suggestNames.length > 0 && (
              <div className="mt-1 grid gap-1.5">
                <span className="text-muted-foreground text-xs">
                  Suggestions
                </span>
                <Segmented
                  aria-label="Suggested names"
                  variant="outline"
                  value={
                    dialog.suggestNames.some((s) => s.name === trimmed)
                      ? trimmed
                      : null
                  }
                  onValueChange={setValue}
                >
                  {dialog.suggestNames.map((s) => (
                    <SegmentedItem
                      key={s.name}
                      value={s.name}
                      className="font-mono text-xs font-normal"
                    >
                      {s.name}
                    </SegmentedItem>
                  ))}
                </Segmented>
              </div>
            )}
          </div>
          {dialog?.withFramework && (
            <div className="grid gap-2">
              <Label>Tech stack</Label>
              <StackCombobox value={framework} onChange={setFramework} />
              <p className="text-muted-foreground text-xs">
                Used to suggest file names, like{" "}
                <code className="font-mono">.env.local</code> for Next.js.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !trimmed || duplicate}>
              {busy ? "Saving..." : (dialog?.action ?? submitLabel(dialog?.title))}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
      {cropSrc && (
        <AvatarCropDialog
          key={cropSrc}
          src={cropSrc}
          onCancel={() => setCropSrc(null)}
          onCropped={(dataUrl) => {
            setIconUpload(dataUrl);
            setIconInput("");
            setCropSrc(null);
          }}
        />
      )}
    </Dialog>
  );
}

function DialogIconPreview({ icon }: { icon: string | null }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [icon]);
  return (
    <div className="bg-background ring-border flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md ring-1">
      {icon && !broken ? (
        // Edge to edge: the tile is the logo, not a frame around it.
        <img
          src={icon}
          alt=""
          className="size-full object-cover"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      ) : (
        <ImageIcon className="text-muted-foreground size-4" aria-hidden="true" />
      )}
    </div>
  );
}
