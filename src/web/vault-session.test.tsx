// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { KdfParams, VaultKeyMaterial, WrappedKey } from "../shared/types.ts";
import { VaultProvider } from "./vault-session.tsx";
import { useVault, WrongPassphraseError } from "./vault-context.ts";
import { enrollPasskeyWrap } from "../shared/crypto.ts";
import { bytesToBase64, type Bytes } from "../shared/encoding.ts";
import { UNLOCK_PRF_SALT_B64 } from "./lib/passkey-prf.ts";

// In-memory stand-in for the server. Real crypto runs; only the network is faked.
const state = vi.hoisted(() => ({
  stored: null as VaultKeyMaterial | null,
  failPassphraseWrites: false,
  passkeyWraps: [] as Array<{
    passkeyId: string;
    credentialId: string;
    prfSalt: string;
    wrappedDek: WrappedKey;
  }>,
}));

vi.mock("./vault-api.ts", () => {
  class VaultWriteError extends Error {}
  return {
    VaultWriteError,
    fetchVault: async () =>
      state.stored
        ? {
            exists: true,
            hasPassphrase: Boolean(state.stored.kdfParams),
            keyMaterial: state.stored,
            recoveryConfirmedAt: null,
            passkeyWraps: state.passkeyWraps,
          }
        : { exists: false },
    createVault: async (
      m: VaultKeyMaterial | { wrappedDekRecovery: WrappedKey; passkey: (typeof state.passkeyWraps)[number] },
    ) => {
      if ("passkey" in m) {
        state.stored = { kdfParams: null, wrappedDek: null, wrappedDekRecovery: m.wrappedDekRecovery };
        state.passkeyWraps = [m.passkey];
      } else {
        state.stored = m;
      }
    },
    updateVaultPassphrase: async (kdfParams: KdfParams, wrappedDek: WrappedKey) => {
      if (state.failPassphraseWrites) throw new VaultWriteError("outage");
      if (!state.stored) throw new Error("no vault");
      state.stored = { ...state.stored, kdfParams, wrappedDek };
    },
    updateVaultRecovery: async (wrappedDekRecovery: WrappedKey) => {
      if (state.stored) state.stored = { ...state.stored, wrappedDekRecovery };
    },
    confirmRecoverySaved: async () => {},
    updateVaultPasskey: async (wrap: (typeof state.passkeyWraps)[number]) => {
      state.passkeyWraps = [
        ...state.passkeyWraps.filter((w) => w.passkeyId !== wrap.passkeyId),
        wrap,
      ];
    },
    deleteVaultPasskey: async (passkeyId: string) => {
      state.passkeyWraps = state.passkeyWraps.filter(
        (w) => w.passkeyId !== passkeyId,
      );
    },
  };
});

// Fake authenticator: a stable 32-byte PRF secret per credential id. Real
// HKDF/AES run downstream; only the WebAuthn ceremony is faked.
const prfState = vi.hoisted(() => ({
  secrets: new Map<string, Uint8Array>(),
  requests: [] as Array<Array<{ credentialId: string; salt: Uint8Array; second?: Uint8Array }>>,
}));

vi.mock("./lib/passkey-prf.ts", () => {
  class PasskeyPrfError extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  }
  // Like a real authenticator, the output depends on the salt as well.
  const evaluate = async (secret: Uint8Array, salt: Uint8Array) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array([...secret, ...salt])));
  const UNLOCK_PRF_SALT_B64 = "yiXXpReqgRsY0rMMcqZBiITabekwozRpHEAQ+lWGfxQ=";
  return {
    PasskeyPrfError,
    UNLOCK_PRF_SALT_B64,
    unlockPrfSalt: () => Uint8Array.from(atob(UNLOCK_PRF_SALT_B64), (c) => c.charCodeAt(0)),
    evaluate,
    getPrfSecret: async (
      requests: Array<{ credentialId: string; salt: Uint8Array; second?: Uint8Array }>,
    ) => {
      prfState.requests.push(requests);
      for (const r of requests) {
        const secret = prfState.secrets.get(r.credentialId);
        if (!secret) continue;
        const out = { credentialId: r.credentialId, secret: await evaluate(secret, r.salt) };
        return r.second ? { ...out, second: await evaluate(secret, r.second) } : out;
      }
      throw new PasskeyPrfError("no-secret", "no PRF for these credentials");
    },
  };
});

// In-memory stand-in for the IndexedDB DEK cache (persistence across reloads).
const dekState = vi.hoisted(() => ({ saved: null as CryptoKey | null }));

vi.mock("./dek-store.ts", () => ({
  saveDek: async (_userId: string, dek: CryptoKey) => {
    dekState.saved = dek;
  },
  loadDek: async () => dekState.saved,
  clearDek: async () => {
    dekState.saved = null;
  },
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <VaultProvider userId="user-1">{children}</VaultProvider>
);

beforeEach(() => {
  state.stored = null;
  state.failPassphraseWrites = false;
  state.passkeyWraps = [];
  dekState.saved = null;
  prfState.secrets.clear();
  prfState.requests = [];
});

describe("vault session (unlock gate)", () => {
  it("setup → confirm recovery → unlocked, with a real DEK in memory", async () => {
    const { result } = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("needs-setup"));

    let recoveryKey = "";
    await act(async () => {
      recoveryKey = await result.current.runSetup("a strong passphrase");
    });

    expect(recoveryKey).toMatch(/^KLEF-/);
    // Not unlocked until the user confirms they saved the recovery key.
    expect(result.current.status).toBe("needs-setup");
    expect(result.current.dek).toBeNull();

    act(() => result.current.finishSetup());
    expect(result.current.status).toBe("unlocked");
    expect(result.current.dek).not.toBeNull();
  });

  it("starts locked when a vault already exists; unlock requires the right passphrase", async () => {
    // Seed a vault by running setup once.
    const setup = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(setup.result.current.status).toBe("needs-setup"));
    await act(async () => {
      await setup.result.current.runSetup("correct passphrase");
    });

    // A fresh provider now finds an existing vault → locked.
    const { result } = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("locked"));

    // Wrong passphrase is rejected and leaves the vault locked.
    await expect(
      act(async () => {
        await result.current.unlock("wrong passphrase");
      }),
    ).rejects.toThrow();
    expect(result.current.status).toBe("locked");
    expect(result.current.dek).toBeNull();

    // Correct passphrase unlocks.
    await act(async () => {
      await result.current.unlock("correct passphrase");
    });
    expect(result.current.status).toBe("unlocked");
    expect(result.current.dek).not.toBeNull();
  });

  it("remembers the unlock across reloads; lock forgets it; recovery still works", async () => {
    const seed = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(seed.result.current.status).toBe("needs-setup"));
    let recoveryKey = "";
    await act(async () => {
      recoveryKey = await seed.result.current.runSetup("pw for recovery test");
    });
    act(() => seed.result.current.finishSetup());
    expect(seed.result.current.status).toBe("unlocked");

    // A fresh provider (simulating a reload) restores the remembered DEK
    // instead of prompting for the passphrase again.
    const reloaded = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(reloaded.result.current.status).toBe("unlocked"));
    expect(reloaded.result.current.dek).not.toBeNull();

    // Locking forgets it, so the next load is locked again.
    act(() => reloaded.result.current.lock());
    expect(reloaded.result.current.status).toBe("locked");
    expect(reloaded.result.current.dek).toBeNull();

    const afterLock = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(afterLock.result.current.status).toBe("locked"));

    // The recovery key still unlocks (resetting the passphrase on the way).
    await act(async () => {
      await afterLock.result.current.recoverAndReset(recoveryKey, "next pw 1");
    });
    expect(afterLock.result.current.status).toBe("unlocked");
  });

  it("recovery reset persists a new passphrase; the forgotten one is gone", async () => {
    const seed = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(seed.result.current.status).toBe("needs-setup"));
    let recoveryKey = "";
    await act(async () => {
      recoveryKey = await seed.result.current.runSetup("forgotten pw");
    });

    // Locked user resets through the recovery flow.
    const locked = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(locked.result.current.status).toBe("locked"));
    await act(async () => {
      await locked.result.current.recoverAndReset(recoveryKey, "brand new pw");
    });
    expect(locked.result.current.status).toBe("unlocked");
    expect(locked.result.current.dek).not.toBeNull();

    // After a lock (fresh provider), the new passphrase unlocks and the
    // forgotten one no longer does; the recovery key survives the reset.
    dekState.saved = null;
    const later = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(later.result.current.status).toBe("locked"));
    await expect(
      act(async () => {
        await later.result.current.unlock("forgotten pw");
      }),
    ).rejects.toThrow();
    await act(async () => {
      await later.result.current.unlock("brand new pw");
    });
    expect(later.result.current.status).toBe("unlocked");
  });

  it("unlock validates against fresh material after a change elsewhere", async () => {
    // Device A sets up and stays mounted with cached key material.
    const deviceA = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(deviceA.result.current.status).toBe("needs-setup"));
    await act(async () => {
      await deviceA.result.current.runSetup("first pw");
    });

    // Device B (fresh provider) changes the passphrase out from under A.
    const deviceB = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(deviceB.result.current.status).toBe("locked"));
    await act(async () => {
      await deviceB.result.current.unlock("first pw");
      await deviceB.result.current.changePassphrase("first pw", "second pw");
    });

    // A's cached material is stale, but unlock refetches: the NEW passphrase
    // works and the OLD one is rejected, without any reload.
    dekState.saved = null;
    await expect(
      act(async () => {
        await deviceA.result.current.unlock("first pw");
      }),
    ).rejects.toThrow();
    await act(async () => {
      await deviceA.result.current.unlock("second pw");
    });
    expect(deviceA.result.current.status).toBe("unlocked");
  });

  it("a failed passphrase write during recovery reset never unlocks", async () => {
    const seed = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(seed.result.current.status).toBe("needs-setup"));
    let recoveryKey = "";
    await act(async () => {
      recoveryKey = await seed.result.current.runSetup("pw before outage");
    });

    const locked = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(locked.result.current.status).toBe("locked"));

    state.failPassphraseWrites = true;
    try {
      await expect(
        act(async () => {
          await locked.result.current.recoverAndReset(recoveryKey, "new pw");
        }),
      ).rejects.toThrow();
    } finally {
      state.failPassphraseWrites = false;
    }
    // Correct key, failed save: still locked, and the old passphrase intact.
    expect(locked.result.current.status).toBe("locked");
    await act(async () => {
      await locked.result.current.unlock("pw before outage");
    });
    expect(locked.result.current.status).toBe("unlocked");
  });

  it.skipIf(typeof BroadcastChannel === "undefined")(
    "locking one tab locks sibling tabs",
    async () => {
      const seed = renderHook(() => useVault(), { wrapper });
      await waitFor(() => expect(seed.result.current.status).toBe("needs-setup"));
      await act(async () => {
        await seed.result.current.runSetup("pw");
      });
      act(() => seed.result.current.finishSetup());

      // A second tab restores the remembered DEK and is unlocked too.
      const sibling = renderHook(() => useVault(), { wrapper });
      await waitFor(() => expect(sibling.result.current.status).toBe("unlocked"));

      act(() => seed.result.current.lock());
      await waitFor(() => expect(sibling.result.current.status).toBe("locked"));
      expect(sibling.result.current.dek).toBeNull();
    },
  );

  it("passkey enrollment needs the right passphrase and then unlocks", async () => {
    prfState.secrets.set(
      "cred-1",
      crypto.getRandomValues(new Uint8Array(32)),
    );

    const seed = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(seed.result.current.status).toBe("needs-setup"));
    await act(async () => {
      await seed.result.current.runSetup("the passphrase");
    });
    act(() => seed.result.current.finishSetup());

    // A wrong passphrase rejects with the typed error (so the UI can blame
    // the passphrase precisely) before any wrap is stored.
    await expect(
      act(async () => {
        await seed.result.current.enrollPasskey("wrong", {
          id: "pk-1",
          credentialId: "cred-1",
        });
      }),
    ).rejects.toThrow(WrongPassphraseError);
    expect(state.passkeyWraps).toHaveLength(0);

    await act(async () => {
      await seed.result.current.enrollPasskey("the passphrase", {
        id: "pk-1",
        credentialId: "cred-1",
      });
    });
    expect(state.passkeyWraps).toHaveLength(1);

    // A fresh provider (reload) sees the wrap and unlocks via the passkey.
    dekState.saved = null;
    const later = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(later.result.current.status).toBe("locked"));
    expect(later.result.current.passkeyWraps).toHaveLength(1);
    await act(async () => {
      await later.result.current.unlockWithPasskey();
    });
    expect(later.result.current.status).toBe("unlocked");
    expect(later.result.current.dek).not.toBeNull();
  });

  it("a different PRF secret cannot unlock; removal disables the path", async () => {
    prfState.secrets.set("cred-2", crypto.getRandomValues(new Uint8Array(32)));

    const seed = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(seed.result.current.status).toBe("needs-setup"));
    await act(async () => {
      await seed.result.current.runSetup("pw");
    });
    act(() => seed.result.current.finishSetup());
    await act(async () => {
      await seed.result.current.enrollPasskey("pw", {
        id: "pk-2",
        credentialId: "cred-2",
      });
    });

    // The authenticator now returns a different secret (e.g. wrong device):
    // the unwrap must fail and the vault stays locked.
    prfState.secrets.set("cred-2", crypto.getRandomValues(new Uint8Array(32)));
    dekState.saved = null;
    const locked = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(locked.result.current.status).toBe("locked"));
    await expect(
      act(async () => {
        await locked.result.current.unlockWithPasskey();
      }),
    ).rejects.toThrow();
    expect(locked.result.current.status).toBe("locked");

    // Removing the wrap disables passkey unlock entirely.
    await act(async () => {
      await locked.result.current.removePasskeyUnlock("pk-2");
    });
    expect(locked.result.current.passkeyWraps).toHaveLength(0);
    await expect(
      act(async () => {
        await locked.result.current.unlockWithPasskey();
      }),
    ).rejects.toThrow(/no passkey/i);
  });

  it("enrolls on the shared salt, and moves an older wrap to it on its next unlock", async () => {
    const authenticator = crypto.getRandomValues(new Uint8Array(32));
    prfState.secrets.set("cred-3", authenticator);
    const seed = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(seed.result.current.status).toBe("needs-setup"));
    await act(async () => {
      await seed.result.current.runSetup("pw");
    });
    act(() => seed.result.current.finishSetup());
    await act(async () => {
      await seed.result.current.enrollPasskey("pw", { id: "pk-3", credentialId: "cred-3" });
    });
    expect(state.passkeyWraps[0]!.prfSalt).toBe(UNLOCK_PRF_SALT_B64);

    // An older wrap, made on a random salt of its own.
    const { evaluate } = (await import("./lib/passkey-prf.ts")) as unknown as {
      evaluate: (s: Uint8Array, salt: Uint8Array) => Promise<Bytes>;
    };
    const oldSalt = crypto.getRandomValues(new Uint8Array(32));
    const material = state.stored!;
    state.passkeyWraps = [
      {
        passkeyId: "pk-3",
        credentialId: "cred-3",
        prfSalt: bytesToBase64(oldSalt),
        wrappedDek: await enrollPasskeyWrap("pw", material.kdfParams!, material.wrappedDek!, await evaluate(authenticator, oldSalt)),
      },
    ];

    dekState.saved = null;
    const locked = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(locked.result.current.status).toBe("locked"));
    await act(async () => {
      await locked.result.current.unlockWithPasskey();
    });
    expect(locked.result.current.status).toBe("unlocked");
    // One touch asked for both salts, and the wrap now sits on the shared one.
    expect(prfState.requests.at(-1)![0]!.second).toBeDefined();
    await waitFor(() => expect(state.passkeyWraps[0]!.prfSalt).toBe(UNLOCK_PRF_SALT_B64));

    // And it still opens the vault.
    dekState.saved = null;
    const again = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(again.result.current.status).toBe("locked"));
    await act(async () => {
      await again.result.current.unlockWithPasskey();
    });
    expect(again.result.current.status).toBe("unlocked");
    expect(prfState.requests.at(-1)![0]!.second).toBeUndefined();
  });

  it("changePassphrase re-wraps for the new passphrase only", async () => {
    const seed = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(seed.result.current.status).toBe("needs-setup"));
    await act(async () => {
      await seed.result.current.runSetup("original pw");
    });
    act(() => seed.result.current.finishSetup());

    // The wrong current passphrase is rejected and writes nothing.
    await expect(
      act(async () => {
        await seed.result.current.changePassphrase("wrong pw", "next pw");
      }),
    ).rejects.toThrow();

    await act(async () => {
      await seed.result.current.changePassphrase("original pw", "next pw");
    });

    dekState.saved = null;
    const later = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(later.result.current.status).toBe("locked"));
    await expect(
      act(async () => {
        await later.result.current.unlock("original pw");
      }),
    ).rejects.toThrow();
    await act(async () => {
      await later.result.current.unlock("next pw");
    });
    expect(later.result.current.status).toBe("unlocked");
  });
});

// Passkey-first: no passphrase is ever created. Real crypto, fake authenticator.
describe("vault session with a passkey-first vault", () => {
  const PASSKEY = { id: "pk-first", credentialId: "cred-first" };

  async function setUpWithPasskey() {
    prfState.secrets.set(PASSKEY.credentialId, crypto.getRandomValues(new Uint8Array(32)));
    const seed = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(seed.result.current.status).toBe("needs-setup"));
    let recoveryKey = "";
    await act(async () => {
      recoveryKey = await seed.result.current.runPasskeySetup(PASSKEY);
    });
    act(() => seed.result.current.finishSetup());
    return { seed, recoveryKey };
  }

  async function lockedAgain() {
    dekState.saved = null;
    const view = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(view.result.current.status).toBe("locked"));
    return view;
  }

  it("sets up with no passphrase, on the shared salt, and the passkey unlocks", async () => {
    const { seed, recoveryKey } = await setUpWithPasskey();
    expect(recoveryKey).toMatch(/^KLEF-/);
    expect(seed.result.current.status).toBe("unlocked");
    expect(seed.result.current.hasPassphrase).toBe(false);
    expect(state.stored).toMatchObject({ kdfParams: null, wrappedDek: null });
    expect(state.passkeyWraps).toEqual([
      expect.objectContaining({ passkeyId: PASSKEY.id, credentialId: PASSKEY.credentialId, prfSalt: UNLOCK_PRF_SALT_B64 }),
    ]);

    const locked = await lockedAgain();
    expect(locked.result.current.hasPassphrase).toBe(false);
    // There is no passphrase to try.
    await expect(
      act(async () => {
        await locked.result.current.unlock("anything");
      }),
    ).rejects.toThrow(WrongPassphraseError);
    await act(async () => {
      await locked.result.current.unlockWithPasskey();
    });
    expect(locked.result.current.status).toBe("unlocked");
  });

  it("uses the PRF secret registration already gave, without asking again", async () => {
    const secret = crypto.getRandomValues(new Uint8Array(32));
    prfState.secrets.set(PASSKEY.credentialId, secret);
    const { evaluate, unlockPrfSalt } = (await import("./lib/passkey-prf.ts")) as unknown as {
      evaluate: (s: Uint8Array, salt: Uint8Array) => Promise<Bytes>;
      unlockPrfSalt: () => Uint8Array;
    };
    const fromRegistration = await evaluate(secret, unlockPrfSalt());
    const seed = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(seed.result.current.status).toBe("needs-setup"));
    await act(async () => {
      await seed.result.current.runPasskeySetup(PASSKEY, fromRegistration);
    });
    expect(prfState.requests).toHaveLength(0);
    act(() => seed.result.current.finishSetup());

    // The wrap it made opens with the same passkey at unlock.
    const locked = await lockedAgain();
    await act(async () => {
      await locked.result.current.unlockWithPasskey();
    });
    expect(locked.result.current.status).toBe("unlocked");
  });

  it("stores nothing when the passkey has no PRF", async () => {
    const seed = renderHook(() => useVault(), { wrapper });
    await waitFor(() => expect(seed.result.current.status).toBe("needs-setup"));
    // No secret registered for this credential: the fake authenticator has no PRF.
    await expect(
      act(async () => {
        await seed.result.current.runPasskeySetup(PASSKEY);
      }),
    ).rejects.toMatchObject({ code: "no-secret" });
    expect(state.stored).toBeNull();
    expect(state.passkeyWraps).toEqual([]);
  });

  it("adds a passphrase with a passkey touch, and then it unlocks too", async () => {
    const { seed } = await setUpWithPasskey();
    await act(async () => {
      await seed.result.current.addPassphrase("an added passphrase");
    });
    expect(seed.result.current.hasPassphrase).toBe(true);

    const locked = await lockedAgain();
    expect(locked.result.current.hasPassphrase).toBe(true);
    await act(async () => {
      await locked.result.current.unlock("an added passphrase");
    });
    expect(locked.result.current.status).toBe("unlocked");
  });

  it("enrolls a second passkey with a touch of the first, and rotates the recovery key the same way", async () => {
    const { seed, recoveryKey: oldRecovery } = await setUpWithPasskey();
    const second = { id: "pk-second", credentialId: "cred-second" };
    prfState.secrets.set(second.credentialId, crypto.getRandomValues(new Uint8Array(32)));

    await act(async () => {
      await seed.result.current.enrollPasskey(null, second);
    });
    expect(state.passkeyWraps.map((w) => w.passkeyId).sort()).toEqual([PASSKEY.id, second.id].sort());

    let newRecovery = "";
    await act(async () => {
      newRecovery = await seed.result.current.rotateRecovery();
    });
    expect(newRecovery).toMatch(/^KLEF-/);
    expect(newRecovery).not.toBe(oldRecovery);

    // Only the second passkey left on this authenticator: it unlocks alone.
    prfState.secrets.delete(PASSKEY.credentialId);
    const locked = await lockedAgain();
    await act(async () => {
      await locked.result.current.unlockWithPasskey();
    });
    expect(locked.result.current.status).toBe("unlocked");

    // The new recovery key works (by setting a passphrase); the old does not.
    const again = await lockedAgain();
    await expect(
      act(async () => {
        await again.result.current.recoverAndReset(oldRecovery, "after recovery");
      }),
    ).rejects.toThrow();
    await act(async () => {
      await again.result.current.recoverAndReset(newRecovery, "after recovery");
    });
    expect(again.result.current.status).toBe("unlocked");
    expect(again.result.current.hasPassphrase).toBe(true);
  });
});
