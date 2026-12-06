// Component-only module (Fast Refresh boundary); the context and useVault
// hook live in vault-context.ts.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  changePassphrase as changePassphraseWrap,
  dekBytesWithPrfSecret,
  enrollPasskeyWrap,
  resetPassphraseWithRecoveryKey,
  rotateRecoveryKey,
  setupVault,
  setupVaultWithPasskey,
  unlockWithPassphrase,
  unlockWithPrfSecret,
  rewrapPasskeyDek,
  unlockWithRecoveryKey,
  wrapDekWithNewRecoveryKey,
  wrapDekWithPassphrase,
  wrapDekWithPrfSecret,
} from "../shared/crypto.ts";
import { base64ToBytes, bytesToBase64, type Bytes } from "../shared/encoding.ts";
import type { PassphraseWrap, VaultKeyMaterial } from "../shared/types.ts";
import type { VaultPasskeyWrap } from "../shared/api-types.ts";
import {
  confirmRecoverySaved,
  createVault,
  deleteVaultPasskey,
  fetchVault,
  updateVaultPasskey,
  updateVaultPassphrase,
  updateVaultRecovery,
  type VaultStatus as VaultApiStatus,
} from "./vault-api.ts";
import { getPrfSecret, UNLOCK_PRF_SALT_B64, unlockPrfSalt } from "./lib/passkey-prf.ts";
import { WrongPassphraseError } from "./vault-context.ts";
import { clearDek, loadDek, saveDek, touchDek } from "./dek-store.ts";
import { takePrefetchedVault } from "./app-prefetch.ts";
import { rememberedKeyMaxAgeMs } from "./lib/auto-lock.ts";
import { VaultContext, type VaultStatus } from "./vault-context.ts";
import { setSessionKeys } from "./team-keyring.ts";
import { vaultHasPassphrase } from "./lib/unlock-methods.ts";

// Cross-tab lock propagation: "lock" must mean locked everywhere, so lock()
// broadcasts and every other tab drops its in-memory DEK. Environments
// without BroadcastChannel just lose the propagation, not local locking.
const LOCK_CHANNEL = "klef:vault-lock";

/** The passphrase wrap, or an error naming the missing passphrase. */
function passphraseWrapOf(material: VaultKeyMaterial): PassphraseWrap {
  if (!material.kdfParams || !material.wrappedDek) {
    throw new WrongPassphraseError("This vault has no passphrase.");
  }
  return { kdfParams: material.kdfParams, wrappedDek: material.wrappedDek };
}

export function VaultProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  const [status, setStatus] = useState<VaultStatus>("loading");
  const [dek, setDek] = useState<CryptoKey | null>(null);
  // Team keys hang off the DEK: opened with it, dropped with it. Set during
  // render, not in an effect, because children's effects (a file pane
  // decrypting) run before this provider's would. Idempotent per DEK.
  setSessionKeys(dek, userId);
  // Optimistic default so the nudge banner never flashes while loading.
  const [recoveryConfirmed, setRecoveryConfirmed] = useState(true);
  const [passkeyWraps, setPasskeyWraps] = useState<VaultPasskeyWrap[]>([]);
  // Every vault had a passphrase before passkey-first setup, so that is the
  // default until the server says otherwise.
  const [hasPassphrase, setHasPassphrase] = useState(true);
  const keyMaterial = useRef<VaultKeyMaterial | null>(null);
  // DEK staged during setup, activated once the recovery key is confirmed saved.
  const pendingDek = useRef<CryptoKey | null>(null);
  // Bumped by retryLoad() to re-run the initial fetch after a load error.
  const [loadNonce, setLoadNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    (takePrefetchedVault(userId) ?? fetchVault())
      .then(async (res) => {
        if (cancelled) return;
        keyMaterial.current = res.keyMaterial ?? null;
        if (!res.exists) {
          setStatus("needs-setup");
          return;
        }
        setRecoveryConfirmed(Boolean(res.recoveryConfirmedAt));
        setPasskeyWraps(res.passkeyWraps ?? []);
        setHasPassphrase(vaultHasPassphrase(res));
        // Skip the unlock prompt if this user's DEK is still remembered from a
        // previous load (persisted non-extractable, never re-derived).
        const cached = await loadDek(userId, rememberedKeyMaxAgeMs());
        if (cancelled) return;
        if (cached) {
          setDek(cached);
          setStatus("unlocked");
        } else {
          setStatus("locked");
        }
      })
      .catch(() => {
        // A thrown fetch is a transient/server fault, NOT "no vault yet":
        // landing existing users on Onboarding dead-ends them (setup 409s).
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [userId, loadNonce]);

  const retryLoad = useCallback(() => setLoadNonce((n) => n + 1), []);

  // Listen for lock broadcasts from sibling tabs.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(LOCK_CHANNEL);
    channel.onmessage = () => {
      setDek(null);
      setStatus((s) => (s === "unlocked" ? "locked" : s));
    };
    return () => channel.close();
  }, []);

  // Keep the persisted DEK's freshness stamp current while unlocked, so an
  // in-use session isn't aged out by the auto-lock-aligned TTL.
  useEffect(() => {
    if (status !== "unlocked") return;
    const id = window.setInterval(() => void touchDek(userId), 60_000);
    return () => window.clearInterval(id);
  }, [status, userId]);

  // Mirrors the passkeyWraps state for callbacks that must not go stale.
  const wrapsRef = useRef<VaultPasskeyWrap[]>([]);
  wrapsRef.current = passkeyWraps;

  /** Take in a fresh GET /api/vault: material, passkey wraps, passphrase or not. */
  const applyVault = useCallback((res: VaultApiStatus) => {
    keyMaterial.current = res.keyMaterial ?? null;
    const wraps = res.passkeyWraps ?? [];
    wrapsRef.current = wraps;
    setPasskeyWraps(wraps);
    if (res.exists) setHasPassphrase(vaultHasPassphrase(res));
  }, []);

  const runSetup = useCallback(async (passphrase: string) => {
    const { keyMaterial: material, recoveryKey, dek: newDek } =
      await setupVault(passphrase);
    await createVault(material);
    keyMaterial.current = material;
    setHasPassphrase(true);
    pendingDek.current = newDek;
    return recoveryKey;
  }, []);

  // Passkey-first setup. The passkey was just registered (Better Auth); its
  // PRF secret on the shared unlock salt wraps a fresh DEK, so sign-in with
  // it can unlock in the same touch later (lib/passkey-sign-in.ts). Nothing is
  // stored until the secret is in hand: a passkey with no PRF throws here and
  // setup falls back to a passphrase.
  const runPasskeySetup = useCallback(
    async (passkey: { id: string; credentialId: string }, prfSecret?: Uint8Array) => {
      let secret = prfSecret ? (new Uint8Array(prfSecret) as Bytes) : null;
      if (!secret) {
        const result = await getPrfSecret([{ credentialId: passkey.credentialId, salt: unlockPrfSalt() }]);
        secret = result.secret;
      }
      try {
        const setup = await setupVaultWithPasskey(secret);
        const wrap: VaultPasskeyWrap = {
          passkeyId: passkey.id,
          credentialId: passkey.credentialId,
          prfSalt: UNLOCK_PRF_SALT_B64,
          wrappedDek: setup.wrappedDekPasskey,
        };
        await createVault({ wrappedDekRecovery: setup.wrappedDekRecovery, passkey: wrap });
        keyMaterial.current = { kdfParams: null, wrappedDek: null, wrappedDekRecovery: setup.wrappedDekRecovery };
        wrapsRef.current = [wrap];
        setPasskeyWraps([wrap]);
        setHasPassphrase(false);
        pendingDek.current = setup.dek;
        return setup.recoveryKey;
      } finally {
        secret.fill(0);
      }
    },
    [],
  );

  const finishSetup = useCallback(() => {
    const key = pendingDek.current;
    setDek(key);
    pendingDek.current = null;
    if (key) void saveDek(userId, key);
    setStatus("unlocked");
    // The setup flow's "I saved my recovery key" checkbox was just ticked.
    setRecoveryConfirmed(true);
    confirmRecoverySaved().catch(() => {
      // Non-critical; the nudge banner simply returns next load.
    });
  }, [userId]);

  // Always prefer the server's current key material: a passphrase change or
  // recovery rotation on another device otherwise leaves this tab validating
  // against a stale wrapping (the old secret accepted, the new one rejected).
  // Falls back to the cached copy only when the refetch itself fails.
  const freshMaterial = useCallback(async (): Promise<VaultKeyMaterial | null> => {
    try {
      applyVault(await fetchVault());
    } catch {
      // Offline or transient: better to try the cached material than nothing.
    }
    return keyMaterial.current;
  }, [applyVault]);

  /**
   * The DEK's raw bytes from a touch of any passkey that unlocks this vault:
   * the proof of access for a re-wrap when there is no passphrase. The caller
   * zeroes them. Throws PasskeyPrfError on cancel, or a plain Error when no
   * passkey is set up for unlock.
   */
  const dekBytesViaPasskey = useCallback(async (): Promise<Bytes> => {
    await freshMaterial();
    const wraps = wrapsRef.current;
    if (wraps.length === 0) throw new Error("No passkey is set up for unlock");
    const result = await getPrfSecret(
      wraps.map((w) => ({ credentialId: w.credentialId, salt: base64ToBytes(w.prfSalt) })),
    );
    try {
      const wrap = wraps.find((w) => w.credentialId === result.credentialId);
      if (!wrap) throw new Error("That passkey is not set up for unlock");
      return await dekBytesWithPrfSecret(result.secret, wrap.wrappedDek);
    } finally {
      result.secret.fill(0);
    }
  }, [freshMaterial]);

  const unlock = useCallback(
    async (passphrase: string) => {
      const material = await freshMaterial();
      if (!material) throw new Error("No vault to unlock");
      const { kdfParams, wrappedDek } = passphraseWrapOf(material);
      const key = await unlockWithPassphrase(passphrase, kdfParams, wrappedDek);
      setDek(key);
      await saveDek(userId, key);
      setStatus("unlocked");
    },
    [userId, freshMaterial],
  );

  // Recovery implies a forgotten passphrase (or, for a vault without one, a
  // lost passkey), so the two happen as one step: prove the recovery key by
  // unwrapping the DEK, persist a passphrase wrap, then unlock. Nothing
  // unlocks until the server accepted the new material.
  const recoverAndReset = useCallback(
    async (recoveryKey: string, newPassphrase: string) => {
      const material = await freshMaterial();
      if (!material) throw new Error("No vault to recover");
      keyMaterial.current = material;
      const key = await unlockWithRecoveryKey(
        recoveryKey,
        material.wrappedDekRecovery,
      );
      const next = await resetPassphraseWithRecoveryKey(
        recoveryKey,
        newPassphrase,
        material.wrappedDekRecovery,
      );
      await updateVaultPassphrase(next.kdfParams, next.wrappedDek);
      keyMaterial.current = { ...material, ...next };
      setHasPassphrase(true);
      setDek(key);
      await saveDek(userId, key);
      setStatus("unlocked");
    },
    [userId, freshMaterial],
  );

  // Regular change while unlocked; the wrong current passphrase fails the
  // unwrap and throws before anything is written.
  const changePassphrase = useCallback(
    async (currentPassphrase: string, newPassphrase: string) => {
      const material = await freshMaterial();
      if (!material) throw new Error("No vault");
      const { kdfParams, wrappedDek } = passphraseWrapOf(material);
      const next = await changePassphraseWrap(
        currentPassphrase,
        newPassphrase,
        kdfParams,
        wrappedDek,
      );
      await updateVaultPassphrase(next.kdfParams, next.wrappedDek);
      keyMaterial.current = { ...material, ...next };
    },
    [freshMaterial],
  );

  // Adding a passphrase to a vault that has none: a passkey touch recovers
  // the DEK bytes, which are wrapped under the new passphrase and zeroed.
  const addPassphrase = useCallback(
    async (newPassphrase: string) => {
      const bytes = await dekBytesViaPasskey();
      let next: PassphraseWrap;
      try {
        next = await wrapDekWithPassphrase(bytes, newPassphrase);
      } finally {
        bytes.fill(0);
      }
      await updateVaultPassphrase(next.kdfParams, next.wrappedDek);
      if (keyMaterial.current) keyMaterial.current = { ...keyMaterial.current, ...next };
      setHasPassphrase(true);
    },
    [dekBytesViaPasskey],
  );

  const rotateRecovery = useCallback(
    async (passphrase?: string) => {
      const material = await freshMaterial();
      if (!material) throw new Error("No vault");
      let rotated: { recoveryKey: string; wrappedDekRecovery: VaultKeyMaterial["wrappedDekRecovery"] };
      if (passphrase !== undefined) {
        const { kdfParams, wrappedDek } = passphraseWrapOf(material);
        rotated = await rotateRecoveryKey(passphrase, kdfParams, wrappedDek);
      } else {
        const bytes = await dekBytesViaPasskey();
        try {
          rotated = await wrapDekWithNewRecoveryKey(bytes);
        } finally {
          bytes.fill(0);
        }
      }
      const { recoveryKey, wrappedDekRecovery } = rotated;
      await updateVaultRecovery(wrappedDekRecovery);
      keyMaterial.current = { ...material, wrappedDekRecovery };
      // Rotating shows the new key with copy/download; the server stamps
      // confirmation on the same write.
      setRecoveryConfirmed(true);
      return recoveryKey;
    },
    [freshMaterial, dekBytesViaPasskey],
  );

  // Passkey unlock: run the PRF ceremony over every enrolled credential and
  // unwrap with whichever the user picked. Fresh wraps are fetched first so
  // an enrollment or removal on another device is respected.
  const unlockWithPasskey = useCallback(async () => {
    let wraps = passkeyWraps;
    try {
      applyVault(await fetchVault());
      wraps = wrapsRef.current;
    } catch {
      // Offline or transient: try the wraps we already have.
    }
    if (wraps.length === 0) {
      throw new Error("No passkey is set up for unlock");
    }
    // A wrap still on its own random salt also asks for the shared one in
    // the same touch, so it can move over and sign-in can unlock it too.
    const result = await getPrfSecret(
      wraps.map((w) => ({
        credentialId: w.credentialId,
        salt: base64ToBytes(w.prfSalt),
        second: w.prfSalt === UNLOCK_PRF_SALT_B64 ? undefined : unlockPrfSalt(),
      })),
    );
    const wrap = wraps.find((w) => w.credentialId === result.credentialId);
    if (!wrap) {
      throw new Error("That passkey is not set up for unlock");
    }
    const key = await unlockWithPrfSecret(result.secret, wrap.wrappedDek);
    setDek(key);
    await saveDek(userId, key);
    setStatus("unlocked");
    if (result.second) {
      const moved: VaultPasskeyWrap = {
        ...wrap,
        prfSalt: UNLOCK_PRF_SALT_B64,
        wrappedDek: await rewrapPasskeyDek(result.secret, wrap.wrappedDek, result.second),
      };
      // Best effort: the old wrap keeps working if this write fails.
      updateVaultPasskey(moved).then(
        () => setPasskeyWraps((prev) => prev.map((w) => (w.passkeyId === moved.passkeyId ? moved : w))),
        () => {},
      );
    }
  }, [userId, passkeyWraps, applyVault]);

  // Enrollment: validate the proof of access before the new passkey's prompt
  // (a wrong passphrase after a biometric ceremony would waste it), then
  // derive the PRF secret and persist the new wrap. With no passphrase, a
  // touch of a passkey that already unlocks is the proof.
  const enrollPasskey = useCallback(
    async (
      passphrase: string | null,
      passkey: { id: string; credentialId: string },
    ) => {
      const material = await freshMaterial();
      if (!material) throw new Error("No vault");
      let dekBytes: Bytes | null = null;
      let wrap: PassphraseWrap | null = null;
      if (passphrase !== null) {
        try {
          wrap = passphraseWrapOf(material);
          await unlockWithPassphrase(passphrase, wrap.kdfParams, wrap.wrappedDek);
        } catch {
          throw new WrongPassphraseError("That passphrase didn't work.");
        }
      } else {
        dekBytes = await dekBytesViaPasskey();
      }
      try {
        const prfSalt = unlockPrfSalt();
        const result = await getPrfSecret([
          { credentialId: passkey.credentialId, salt: prfSalt },
        ]);
        const wrappedDek = dekBytes
          ? await wrapDekWithPrfSecret(dekBytes, result.secret)
          : await enrollPasskeyWrap(passphrase!, wrap!.kdfParams, wrap!.wrappedDek, result.secret);
        result.secret.fill(0);
        const next: VaultPasskeyWrap = {
          passkeyId: passkey.id,
          credentialId: passkey.credentialId,
          prfSalt: bytesToBase64(prfSalt),
          wrappedDek,
        };
        await updateVaultPasskey(next);
        setPasskeyWraps((prev) => [
          ...prev.filter((w) => w.passkeyId !== passkey.id),
          next,
        ]);
      } finally {
        dekBytes?.fill(0);
      }
    },
    [freshMaterial, dekBytesViaPasskey],
  );

  const removePasskeyUnlock = useCallback(async (passkeyId: string) => {
    await deleteVaultPasskey(passkeyId);
    setPasskeyWraps((prev) => prev.filter((w) => w.passkeyId !== passkeyId));
  }, []);

  const lock = useCallback(() => {
    setDek(null);
    void clearDek();
    setStatus("locked");
    if (typeof BroadcastChannel !== "undefined") {
      // Fire-and-close; sibling tabs drop their in-memory DEKs.
      const channel = new BroadcastChannel(LOCK_CHANNEL);
      channel.postMessage("lock");
      channel.close();
    }
  }, []);

  return (
    <VaultContext.Provider
      value={{
        status,
        dek,
        runSetup,
        runPasskeySetup,
        finishSetup,
        unlock,
        recoverAndReset,
        changePassphrase,
        addPassphrase,
        rotateRecovery,
        lock,
        retryLoad,
        recoveryConfirmed,
        hasPassphrase,
        passkeyWraps,
        unlockWithPasskey,
        enrollPasskey,
        removePasskeyUnlock,
      }}
    >
      {children}
    </VaultContext.Provider>
  );
}
