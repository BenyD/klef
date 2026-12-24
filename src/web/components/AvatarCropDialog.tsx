import { useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import { ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";
import { cropImageToDataUrl } from "../lib/crop-image.ts";
import { Button } from "./ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.tsx";

/* A thin track and a raised white thumb, the switch's shapes, in place of the
   browser's own. Each engine names its thumb differently. */
const RANGE =
  "focus-ring h-1 w-full cursor-pointer appearance-none rounded-full bg-input " +
  "[&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-border [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-raised " +
  "[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-border [&::-moz-range-thumb]:bg-white";

// Square crop, matching the app's rounded-square avatar tiles. Nested inside
// the settings dialog; mount with key={src} so state resets per image.
export function AvatarCropDialog({
  src,
  onCancel,
  onCropped,
}: {
  src: string;
  onCancel: () => void;
  onCropped: (dataUrl: string) => void | Promise<void>;
}) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const [busy, setBusy] = useState(false);

  async function apply() {
    if (!area) return;
    setBusy(true);
    try {
      // 128px covers the avatar's largest rendering at 2x.
      await onCropped(await cropImageToDataUrl(src, area, 128));
    } catch {
      toast.error("Couldn't process the image.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Crop your picture</DialogTitle>
        </DialogHeader>
        <div className="bg-muted relative h-64 overflow-hidden rounded-lg">
          <Cropper
            image={src}
            crop={crop}
            zoom={zoom}
            aspect={1}
            showGrid={false}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={(_, pixels) => setArea(pixels)}
          />
        </div>
        <div className="text-muted-foreground flex items-center gap-3">
          <ZoomOut className="size-4 shrink-0" aria-hidden="true" />
          <input
            type="range"
            min={1}
            max={4}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            aria-label="Zoom"
            className={RANGE}
          />
          <ZoomIn className="size-4 shrink-0" aria-hidden="true" />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" onClick={apply} loading={busy} disabled={!area}>
            {busy ? "Saving..." : "Use picture"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
