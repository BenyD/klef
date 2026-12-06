import { describe, expect, it } from "vitest";
import {
  changePassphrase,
  decryptBlob,
  dekBytesWithPrfSecret,
  encryptBlob,
  enrollPasskeyWrap,
  formatRecoveryKey,
  generateRecoveryKey,
  parseRecoveryKey,
  resetPassphraseWithRecoveryKey,
  rewrapPasskeyDek,
  rotateRecoveryKey,
  setupVault,
  setupVaultWithPasskey,
  unlockWithPassphrase,
  unlockWithPrfSecret,
  unlockWithRecoveryKey,
  wrapDekWithNewRecoveryKey,
  wrapDekWithPassphrase,
  wrapDekWithPrfSecret,
} from "./crypto.ts";
import { RECOVERY_KEY } from "./constants.ts";
import { bytesToBase64 } from "./encoding.ts";

const SAMPLE_ENV = `# Klef sample
DATABASE_URL=postgres://user:p@ss@localhost:5432/db

# multiline private key
PRIVATE_KEY="-----BEGIN KEY-----
abc
def
-----END KEY-----"
EMPTY=
UNICODE=café_☕_🔐
`;

describe("blob encryption", () => {
  it("returns a leading byte order mark byte for byte", async () => {
    const { dek } = await setupVault("pw");
    const text = "\uFEFFA=1\r\nB=2\r\n";
    expect(await decryptBlob(dek, await encryptBlob(dek, text))).toBe(text);
  });

  it("round-trips env text byte-for-byte", async () => {
    const { dek } = await setupVault("correct horse battery staple");
    const blob = await encryptBlob(dek, SAMPLE_ENV);
    expect(await decryptBlob(dek, blob)).toBe(SAMPLE_ENV);
  });

  it("uses a fresh nonce each time (ciphertext differs)", async () => {
    const { dek } = await setupVault("pw");
    const a = await encryptBlob(dek, "SAME=value");
    const b = await encryptBlob(dek, "SAME=value");
    expect(a.nonce).not.toBe(b.nonce);
    expect(a.ciphertext).not.toBe(b.ciphertext);
    expect(await decryptBlob(dek, a)).toBe(await decryptBlob(dek, b));
  });

  it("fails to decrypt under a different DEK", async () => {
    const v1 = await setupVault("pw1");
    const v2 = await setupVault("pw2");
    const blob = await encryptBlob(v1.dek, "SECRET=1");
    await expect(decryptBlob(v2.dek, blob)).rejects.toThrow();
  });
});

describe("vault setup + unlock", () => {
  it("unlocks with the passphrase and decrypts setup-era blobs", async () => {
    const passphrase = "a long enough passphrase";
    const { keyMaterial, dek } = await setupVault(passphrase);
    const blob = await encryptBlob(dek, SAMPLE_ENV);

    const unlocked = await unlockWithPassphrase(
      passphrase,
      keyMaterial.kdfParams,
      keyMaterial.wrappedDek,
    );
    expect(await decryptBlob(unlocked, blob)).toBe(SAMPLE_ENV);
  });

  it("rejects the wrong passphrase", async () => {
    const { keyMaterial } = await setupVault("right-passphrase");
    await expect(
      unlockWithPassphrase("wrong-passphrase", keyMaterial.kdfParams, keyMaterial.wrappedDek),
    ).rejects.toThrow();
  });

  it("server material never contains the plaintext DEK or passphrase", async () => {
    const { keyMaterial } = await setupVault("secret-pw");
    const serialized = JSON.stringify(keyMaterial);
    expect(serialized).not.toContain("secret-pw");
    // wrapped DEKs are independent ciphertexts (different nonces).
    expect(keyMaterial.wrappedDek.nonce).not.toBe(
      keyMaterial.wrappedDekRecovery.nonce,
    );
  });
});

describe("recovery key", () => {
  it("unlocks via the recovery key", async () => {
    const { keyMaterial, recoveryKey, dek } = await setupVault("pw");
    const blob = await encryptBlob(dek, SAMPLE_ENV);

    const recovered = await unlockWithRecoveryKey(
      recoveryKey,
      keyMaterial.wrappedDekRecovery,
    );
    expect(await decryptBlob(recovered, blob)).toBe(SAMPLE_ENV);
  });

  it("tolerates user formatting when entering the recovery key", async () => {
    const { keyMaterial, recoveryKey, dek } = await setupVault("pw");
    const blob = await encryptBlob(dek, "X=1");
    const messy = `  ${recoveryKey.toLowerCase().replace(/-/g, " ")}  `;
    const recovered = await unlockWithRecoveryKey(messy, keyMaterial.wrappedDekRecovery);
    expect(await decryptBlob(recovered, blob)).toBe("X=1");
  });

  it("rejects a wrong recovery key", async () => {
    const { keyMaterial } = await setupVault("pw");
    const wrong = generateRecoveryKey().display;
    await expect(
      unlockWithRecoveryKey(wrong, keyMaterial.wrappedDekRecovery),
    ).rejects.toThrow();
  });

  it("refuses a recovery key with extra characters on the end", () => {
    const { display } = generateRecoveryKey();
    expect(() => parseRecoveryKey(`${display}-ZZZZ`)).toThrow();
  });

  it("formats and parses recovery keys symmetrically", () => {
    const { bytes, display } = generateRecoveryKey();
    expect(display.startsWith(`${RECOVERY_KEY.prefix}-`)).toBe(true);
    expect(parseRecoveryKey(display)).toEqual(bytes);
    expect(parseRecoveryKey(formatRecoveryKey(bytes))).toEqual(bytes);
  });
});

describe("passphrase change (re-wrap only)", () => {
  it("new passphrase unlocks, old fails, recovery + old blobs still work", async () => {
    const { keyMaterial, recoveryKey, dek } = await setupVault("old-pw");
    const blob = await encryptBlob(dek, SAMPLE_ENV); // encrypted before the change

    const { kdfParams, wrappedDek } = await changePassphrase(
      "old-pw",
      "new-pw",
      keyMaterial.kdfParams,
      keyMaterial.wrappedDek,
    );

    // New passphrase works and decrypts pre-change blobs (DEK is unchanged).
    const viaNew = await unlockWithPassphrase("new-pw", kdfParams, wrappedDek);
    expect(await decryptBlob(viaNew, blob)).toBe(SAMPLE_ENV);

    // Old passphrase no longer unlocks the re-wrapped DEK.
    await expect(
      unlockWithPassphrase("old-pw", kdfParams, wrappedDek),
    ).rejects.toThrow();

    // Recovery key is untouched and still works.
    const viaRecovery = await unlockWithRecoveryKey(
      recoveryKey,
      keyMaterial.wrappedDekRecovery,
    );
    expect(await decryptBlob(viaRecovery, blob)).toBe(SAMPLE_ENV);

    // Re-wrap used fresh KDF salt.
    expect(kdfParams.salt).not.toBe(keyMaterial.kdfParams.salt);
  });
});

describe("passphrase reset via recovery key (re-wrap only)", () => {
  it("new passphrase unlocks, old fails, recovery + old blobs still work", async () => {
    const { keyMaterial, recoveryKey, dek } = await setupVault("forgotten-pw");
    const blob = await encryptBlob(dek, SAMPLE_ENV); // encrypted before the reset

    const { kdfParams, wrappedDek } = await resetPassphraseWithRecoveryKey(
      recoveryKey,
      "fresh-pw",
      keyMaterial.wrappedDekRecovery,
    );

    // The new passphrase works and decrypts pre-reset blobs (DEK unchanged).
    const viaNew = await unlockWithPassphrase("fresh-pw", kdfParams, wrappedDek);
    expect(await decryptBlob(viaNew, blob)).toBe(SAMPLE_ENV);

    // The forgotten passphrase no longer unlocks the re-wrapped DEK.
    await expect(
      unlockWithPassphrase("forgotten-pw", kdfParams, wrappedDek),
    ).rejects.toThrow();

    // The recovery wrapping is untouched, so the same key still works.
    const viaRecovery = await unlockWithRecoveryKey(
      recoveryKey,
      keyMaterial.wrappedDekRecovery,
    );
    expect(await decryptBlob(viaRecovery, blob)).toBe(SAMPLE_ENV);
  });

  it("requires the correct recovery key", async () => {
    const { keyMaterial } = await setupVault("pw");
    const { recoveryKey: otherKey } = await setupVault("other");
    await expect(
      resetPassphraseWithRecoveryKey(
        otherKey,
        "fresh-pw",
        keyMaterial.wrappedDekRecovery,
      ),
    ).rejects.toThrow();
  });
});

describe("recovery-key rotation (re-wrap only)", () => {
  it("new key unlocks, old key fails, passphrase + old blobs still work", async () => {
    const { keyMaterial, recoveryKey: oldKey, dek } = await setupVault("pw");
    const blob = await encryptBlob(dek, SAMPLE_ENV); // encrypted before rotation

    const { recoveryKey: newKey, wrappedDekRecovery } = await rotateRecoveryKey(
      "pw",
      keyMaterial.kdfParams,
      keyMaterial.wrappedDek,
    );

    // New recovery key unlocks the same DEK (pre-rotation blobs decrypt).
    const viaNew = await unlockWithRecoveryKey(newKey, wrappedDekRecovery);
    expect(await decryptBlob(viaNew, blob)).toBe(SAMPLE_ENV);

    // The old recovery key no longer matches the new wrapping.
    await expect(
      unlockWithRecoveryKey(oldKey, wrappedDekRecovery),
    ).rejects.toThrow();

    // The passphrase wrapping is untouched.
    const viaPassphrase = await unlockWithPassphrase(
      "pw",
      keyMaterial.kdfParams,
      keyMaterial.wrappedDek,
    );
    expect(await decryptBlob(viaPassphrase, blob)).toBe(SAMPLE_ENV);
  });

  it("requires the correct passphrase", async () => {
    const { keyMaterial } = await setupVault("right-pw");
    await expect(
      rotateRecoveryKey("wrong-pw", keyMaterial.kdfParams, keyMaterial.wrappedDek),
    ).rejects.toThrow();
  });
});

describe("passkey (PRF) unlock", () => {
  const prfSecret = () => crypto.getRandomValues(new Uint8Array(32));

  it("enrolls with the passphrase and unlocks with the PRF secret", async () => {
    const passphrase = "a long enough passphrase";
    const { keyMaterial, dek } = await setupVault(passphrase);
    const blob = await encryptBlob(dek, "SECRET=1");

    const secret = prfSecret();
    const wrappedDekPasskey = await enrollPasskeyWrap(
      passphrase,
      keyMaterial.kdfParams,
      keyMaterial.wrappedDek,
      secret,
    );

    const unlocked = await unlockWithPrfSecret(secret, wrappedDekPasskey);
    expect(await decryptBlob(unlocked, blob)).toBe("SECRET=1");
  });

  it("moves a passkey wrap to a new PRF secret, and refuses a wrong old one", async () => {
    const passphrase = "passkey passphrase";
    const { keyMaterial, dek } = await setupVault(passphrase);
    const blob = await encryptBlob(dek, "SECRET=1");
    const oldSecret = prfSecret();
    const wrapped = await enrollPasskeyWrap(passphrase, keyMaterial.kdfParams, keyMaterial.wrappedDek, oldSecret);

    const newSecret = prfSecret();
    const moved = await rewrapPasskeyDek(oldSecret, wrapped, newSecret);
    expect(await decryptBlob(await unlockWithPrfSecret(newSecret, moved), blob)).toBe("SECRET=1");
    await expect(unlockWithPrfSecret(oldSecret, moved)).rejects.toThrow();
    await expect(rewrapPasskeyDek(prfSecret(), wrapped, newSecret)).rejects.toThrow();
  });

  it("rejects enrollment with a wrong passphrase", async () => {
    const { keyMaterial } = await setupVault("right passphrase");
    await expect(
      enrollPasskeyWrap(
        "wrong passphrase",
        keyMaterial.kdfParams,
        keyMaterial.wrappedDek,
        prfSecret(),
      ),
    ).rejects.toThrow();
  });

  it("rejects unlock with a different PRF secret", async () => {
    const passphrase = "a long enough passphrase";
    const { keyMaterial } = await setupVault(passphrase);
    const wrapped = await enrollPasskeyWrap(
      passphrase,
      keyMaterial.kdfParams,
      keyMaterial.wrappedDek,
      prfSecret(),
    );
    await expect(unlockWithPrfSecret(prfSecret(), wrapped)).rejects.toThrow();
  });

  it("keeps passphrase and recovery unlock working after enrollment", async () => {
    const passphrase = "a long enough passphrase";
    const { keyMaterial, recoveryKey, dek } = await setupVault(passphrase);
    const blob = await encryptBlob(dek, "STILL=works");

    await enrollPasskeyWrap(
      passphrase,
      keyMaterial.kdfParams,
      keyMaterial.wrappedDek,
      prfSecret(),
    );

    const viaPassphrase = await unlockWithPassphrase(
      passphrase,
      keyMaterial.kdfParams,
      keyMaterial.wrappedDek,
    );
    expect(await decryptBlob(viaPassphrase, blob)).toBe("STILL=works");

    const viaRecovery = await unlockWithRecoveryKey(
      recoveryKey,
      keyMaterial.wrappedDekRecovery,
    );
    expect(await decryptBlob(viaRecovery, blob)).toBe("STILL=works");
  });

  it("never embeds the PRF secret in the wrap", async () => {
    const passphrase = "a long enough passphrase";
    const { keyMaterial } = await setupVault(passphrase);
    const secret = prfSecret();
    const wrapped = await enrollPasskeyWrap(
      passphrase,
      keyMaterial.kdfParams,
      keyMaterial.wrappedDek,
      secret,
    );
    const serialized = JSON.stringify(wrapped);
    // Base64 of the raw secret must not appear anywhere in the material.
    const b64 = btoa(String.fromCharCode(...secret));
    expect(serialized).not.toContain(b64);
  });
});

describe("passkey-first vault (no passphrase)", () => {
  const prfSecret = () => crypto.getRandomValues(new Uint8Array(32));

  it("sets up under a PRF secret and the recovery key, and both open the data", async () => {
    const secret = prfSecret();
    const { wrappedDekPasskey, wrappedDekRecovery, recoveryKey, dek } = await setupVaultWithPasskey(secret);
    const blob = await encryptBlob(dek, "SECRET=1");

    expect(await decryptBlob(await unlockWithPrfSecret(secret, wrappedDekPasskey), blob)).toBe("SECRET=1");
    expect(await decryptBlob(await unlockWithRecoveryKey(recoveryKey, wrappedDekRecovery), blob)).toBe("SECRET=1");
    await expect(unlockWithPrfSecret(prfSecret(), wrappedDekPasskey)).rejects.toThrow();
  });

  it("never embeds the PRF secret or the DEK in what the server stores", async () => {
    const secret = prfSecret();
    const { wrappedDekPasskey, wrappedDekRecovery } = await setupVaultWithPasskey(secret);
    const stored = JSON.stringify({ wrappedDekPasskey, wrappedDekRecovery });
    expect(stored).not.toContain(bytesToBase64(secret));
  });

  it("adds a passphrase from passkey-recovered DEK bytes", async () => {
    const secret = prfSecret();
    const { wrappedDekPasskey, dek } = await setupVaultWithPasskey(secret);
    const blob = await encryptBlob(dek, "ADDED=passphrase");

    const bytes = await dekBytesWithPrfSecret(secret, wrappedDekPasskey);
    const wrap = await wrapDekWithPassphrase(bytes, "a new passphrase");
    const viaPassphrase = await unlockWithPassphrase("a new passphrase", wrap.kdfParams, wrap.wrappedDek);
    expect(await decryptBlob(viaPassphrase, blob)).toBe("ADDED=passphrase");
    await expect(unlockWithPassphrase("not it", wrap.kdfParams, wrap.wrappedDek)).rejects.toThrow();
  });

  it("enrolls a second passkey and rotates the recovery key from passkey-recovered bytes", async () => {
    const first = prfSecret();
    const { wrappedDekPasskey, recoveryKey: oldRecovery, wrappedDekRecovery: oldWrap, dek } =
      await setupVaultWithPasskey(first);
    const blob = await encryptBlob(dek, "TWO=passkeys");
    const bytes = await dekBytesWithPrfSecret(first, wrappedDekPasskey);

    const second = prfSecret();
    const secondWrap = await wrapDekWithPrfSecret(bytes, second);
    expect(await decryptBlob(await unlockWithPrfSecret(second, secondWrap), blob)).toBe("TWO=passkeys");

    const { recoveryKey, wrappedDekRecovery } = await wrapDekWithNewRecoveryKey(bytes);
    expect(recoveryKey).not.toBe(oldRecovery);
    expect(await decryptBlob(await unlockWithRecoveryKey(recoveryKey, wrappedDekRecovery), blob)).toBe("TWO=passkeys");
    await expect(unlockWithRecoveryKey(oldRecovery, wrappedDekRecovery)).rejects.toThrow();
    // The old wrap is only replaced once the server stores the new one.
    expect(await decryptBlob(await unlockWithRecoveryKey(oldRecovery, oldWrap), blob)).toBe("TWO=passkeys");
  });

  it("recovers a passkey-first vault into a passphrase with the recovery key", async () => {
    const { wrappedDekRecovery, recoveryKey, dek } = await setupVaultWithPasskey(prfSecret());
    const blob = await encryptBlob(dek, "LOST=passkey");
    const next = await resetPassphraseWithRecoveryKey(recoveryKey, "the new passphrase", wrappedDekRecovery);
    const key = await unlockWithPassphrase("the new passphrase", next.kdfParams, next.wrappedDek);
    expect(await decryptBlob(key, blob)).toBe("LOST=passkey");
  });
});
