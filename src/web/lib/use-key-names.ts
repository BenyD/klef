import { useEffect, useRef, useState } from "react";
import { decryptVersion } from "../team-files.ts";
import type { WorkspaceNode } from "../../shared/api-types.ts";
import { getCurrentVersion } from "../structure-api.ts";
import { useVault } from "../vault-context.ts";
import { detectFormat } from "./config-format.ts";
import { keysOf } from "../../shared/env-drift.ts";

/** Key names per file id, for the files whose keys are known so far. */
export type KeyNames = ReadonlyMap<string, readonly string[]>;

/**
 * Key names (never values) of every dotenv file in the given workspaces, for
 * the command menu (current workspace) and the key finder (all of them).
 * Pass a memoized array: a new one each render restarts the work. Files are decrypted in the browser only while `active` (the
 * menu is open) and the vault is unlocked; each file's names are cached
 * against its current version id, so reopening the menu only decrypts what
 * changed. The decrypted text is dropped as soon as its names are read, and
 * the cache lives in this component, so locking (which unmounts the vault
 * UI) discards it.
 */
export function useKeyNames(
  workspaces: readonly WorkspaceNode[],
  active: boolean,
): { names: KeyNames; loading: boolean } {
  const { dek } = useVault();
  const cache = useRef(
    new Map<string, { versionId: string; keys: string[] }>(),
  );
  const [names, setNames] = useState<KeyNames>(new Map());
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!active || !dek) return;
    let cancelled = false;
    const files = workspaces
      .flatMap((w) => w.projects.flatMap((p) => p.files))
      .filter(
        (f) =>
          f.currentVersionId !== null && detectFormat(f.name) === "dotenv",
      );
    const stale = files.filter(
      (f) => cache.current.get(f.id)?.versionId !== f.currentVersionId,
    );

    const publish = () =>
      setNames(
        new Map(
          files.flatMap((f) => {
            const hit = cache.current.get(f.id);
            return hit ? [[f.id, hit.keys] as const] : [];
          }),
        ),
      );

    publish();
    setLoading(stale.length > 0);
    if (stale.length === 0) return;
    Promise.all(
      stale.map(async (f) => {
        const { version } = await getCurrentVersion(f.id);
        if (!version) return;
        const text = await decryptVersion(dek, version, f.id);
        cache.current.set(f.id, { versionId: version.id, keys: keysOf(text) });
      }),
    )
      // A file that fails to load just has no keys to offer; the menu's
      // file and action search are unaffected.
      .catch(() => {})
      .finally(() => {
        if (cancelled) return;
        publish();
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active, dek, workspaces]);

  return { names, loading };
}
