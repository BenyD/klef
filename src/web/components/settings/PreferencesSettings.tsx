import {
  setConfirmLoadVersion,
  setConfirmSaveReview,
  useConfirmLoadVersion,
  useConfirmSaveReview,
} from "../../lib/preferences.ts";
import { SettingRow, SettingsSection } from "../settings-layout.tsx";
import { Switch } from "../ui/switch.tsx";

// Per-device behavior toggles (localStorage, not vault data).
export function PreferencesSection() {
  const confirmSave = useConfirmSaveReview();
  const confirmLoad = useConfirmLoadVersion();
  return (
    <>
      <SettingsSection title="Editor">
        <SettingRow
          label="Review changes before saving"
          hint="Show the diff each time you save a version."
          htmlFor="settings-confirm-save"
          control={
            <Switch
              id="settings-confirm-save"
              checked={confirmSave}
              onCheckedChange={setConfirmSaveReview}
            />
          }
        />
        <SettingRow
          label="Warn before replacing unsaved edits"
          hint="Ask before loading a version over edits you haven't saved."
          htmlFor="settings-confirm-load"
          control={
            <Switch
              id="settings-confirm-load"
              checked={confirmLoad}
              onCheckedChange={setConfirmLoadVersion}
            />
          }
        />
      </SettingsSection>
    </>
  );
}
