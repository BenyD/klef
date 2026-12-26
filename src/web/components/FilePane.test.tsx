// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptBlob, importAesKey, randomBytes } from "../../shared/crypto.ts";
import type { EncryptedBlob } from "../../shared/types.ts";
import { FilePane } from "./FilePane.tsx";

// A real DEK shared with the mocked useVault, so encryption in the component is
// genuine and we can decrypt what it persists.
const holder = vi.hoisted(() => ({
  dek: null as CryptoKey | null,
  saved: [] as { fileId: string; blob: EncryptedBlob }[],
  current: null as { id: string; blob: EncryptedBlob; createdAt: string } | null,
}));

vi.mock("../vault-context.ts", () => ({
  useVault: () => ({ dek: holder.dek }),
}));

vi.mock("../structure-api.ts", () => ({
  getCurrentVersion: async () => ({ version: holder.current }),
  saveVersion: async (fileId: string, blob: EncryptedBlob) => {
    holder.saved.push({ fileId, blob });
    holder.current = { id: "v-new", blob, createdAt: "now" };
    return { id: "v-new", createdAt: "now" };
  },
}));

beforeAll(async () => {
  holder.dek = await importAesKey(randomBytes(32));
});
beforeEach(() => {
  holder.saved = [];
  holder.current = null;
});
afterEach(cleanup);

describe("FilePane (the save loop)", () => {
  it("encrypts the pasted text and persists a blob that decrypts back", async () => {
    render(<FilePane file={{ id: "f1", name: ".env", projectId: "p1", project: "p", workspace: "w", environment: null }} onSaved={() => {}} />);

    const textarea = await screen.findByPlaceholderText(/Paste your config/i);
    const content = "API_KEY=abc123\n# comment\nDB_URL=postgres://x\n";
    fireEvent.change(textarea, { target: { value: content } });

    const save = screen.getByRole("button", { name: /save version/i }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    fireEvent.click(save);

    // The review dialog gates the save; nothing persists until confirmed.
    expect(holder.saved).toHaveLength(0);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Review changes");
    fireEvent.click(
      within(dialog).getByRole("button", { name: /save version/i }),
    );

    await waitFor(() => expect(holder.saved).toHaveLength(1));

    // The server only ever received an opaque blob, not the plaintext.
    const blob = holder.saved[0]!.blob;
    expect(JSON.stringify(blob)).not.toContain("API_KEY");
    expect(blob.alg).toBe("AES-GCM");
    // …and that blob decrypts back to exactly what was typed.
    expect(await decryptBlob(holder.dek!, blob)).toBe(content);
  });

  it("shows a diff against the stored version and disables save when unchanged", async () => {
    // Seed a stored version "A=1".
    const { encryptBlob } = await import("../../shared/crypto.ts");
    holder.current = {
      id: "v0",
      blob: await encryptBlob(holder.dek!, "A=1"),
      createdAt: "now",
    };

    render(
      <FilePane file={{ id: "f2", name: ".env", projectId: "p1", project: "p", workspace: "w", environment: null }} onSaved={() => {}} />,
    );

    const textarea = await screen.findByDisplayValue("A=1");
    const save = () =>
      screen.getByRole("button", { name: /save version/i }) as HTMLButtonElement;
    // No changes yet → save disabled.
    expect(save().disabled).toBe(true);

    fireEvent.change(textarea, { target: { value: "A=2" } });
    expect(save().disabled).toBe(false);

    // A change reveals the review trigger; opening it renders the diff sheet
    // (portaled to body), showing the removed line (the new line is also in
    // the textarea, so we assert on the removed one which only appears here).
    fireEvent.click(screen.getByRole("button", { name: /review/i }));
    await waitFor(() =>
      expect(document.querySelector('[data-diff="remove"]')?.textContent).toContain("A=1"),
    );
    expect(document.querySelector('[data-diff="add"]')?.textContent).toContain("A=2");

    // Reverting the edit hides the review toggle again.
    fireEvent.change(textarea, { target: { value: "A=1" } });
    expect(save().disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /review/i })).toBeNull();
  });
});

describe("FilePane review folding", () => {
  it("folds unchanged lines far from the edit and expands them on demand", async () => {
    const { encryptBlob } = await import("../../shared/crypto.ts");
    const lines = Array.from({ length: 40 }, (_, i) => `KEY_${i}=v`);
    holder.current = {
      id: "v0",
      blob: await encryptBlob(holder.dek!, lines.join("\n")),
      createdAt: "now",
    };

    render(
      <FilePane
        file={{ id: "f3", name: ".env", projectId: "p1", project: "p", workspace: "w", environment: null }}
        onSaved={() => {}}
      />,
    );

    const textarea = await screen.findByPlaceholderText(/Paste your config/i);
    await waitFor(() =>
      expect((textarea as HTMLTextAreaElement).value).toContain("KEY_39=v"),
    );
    fireEvent.change(textarea, {
      target: { value: [...lines, "LAST=1"].join("\n") },
    });
    fireEvent.click(screen.getByRole("button", { name: /review/i }));

    const sameLines = () =>
      [...document.querySelectorAll('[data-diff="same"]')].map(
        (el) => el.textContent ?? "",
      );

    // The edit is at the bottom; the top of the file is behind a fold, so the
    // change is on screen without scrolling past 37 untouched lines.
    const fold = await waitFor(() => {
      const el = document.querySelector('[data-diff="gap"]');
      if (!el) throw new Error("no fold");
      return el as HTMLButtonElement;
    });
    expect(fold.textContent).toContain("Show 37 unchanged lines");
    expect(sameLines().some((t) => t.includes("KEY_0=v"))).toBe(false);
    // Three lines of context still anchor the addition.
    expect(sameLines().some((t) => t.includes("KEY_39=v"))).toBe(true);

    fireEvent.click(fold);
    expect(sameLines().some((t) => t.includes("KEY_0=v"))).toBe(true);
    expect(document.querySelector('[data-diff="gap"]')).toBeNull();

    // Folds are keyed by content, not position, so editing elsewhere doesn't
    // snap shut the run the user just opened to read.
    fireEvent.change(textarea, {
      target: { value: [...lines, "LAST=2"].join("\n") },
    });
    await waitFor(() =>
      expect(sameLines().some((t) => t.includes("KEY_0=v"))).toBe(true),
    );
    expect(document.querySelector('[data-diff="gap"]')).toBeNull();
  });
});

describe("FilePane format gating", () => {
  it("offers the table view for a dotenv file", async () => {
    render(
      <FilePane
        file={{ id: "fd", name: ".env", projectId: "p1", project: "p", workspace: "w", environment: null }}
        onSaved={() => {}}
      />,
    );
    await screen.findByPlaceholderText(/Paste your config/i);
    expect(screen.getByRole("tab", { name: /^table$/i })).toBeTruthy();
  });

  it("hides the table and shows the format for a non-dotenv file", async () => {
    render(
      <FilePane
        file={{ id: "fj", name: "config.json", projectId: "p1", project: "p", workspace: "w", environment: null }}
        onSaved={() => {}}
      />,
    );
    await screen.findByPlaceholderText(/Paste your config/i);
    // No KV table lens for JSON; the detected format is shown instead.
    expect(screen.queryByRole("tab", { name: /^table$/i })).toBeNull();
    expect(screen.getByText("json")).toBeTruthy();
  });
});

describe("FilePane opened by klef ask", () => {
  const file = { id: "f1", name: ".env.local", projectId: "p1", project: "lensdrop", workspace: "w", environment: null };
  const stripe = { fileId: "f1", names: ["STRIPE_SECRET_KEY"], reason: "Stripe test checkout", from: null };

  async function storedText(text: string) {
    const { encryptBlob } = await import("../../shared/crypto.ts");
    holder.current = { id: "v0", blob: await encryptBlob(holder.dek!, text), createdAt: "then" };
  }

  it("shows only the asked-for key, and saving it sets that one line and finishes the ask", async () => {
    await storedText("A=1\nOTHER_SECRET=hidden\n");
    const onAskDone = vi.fn();
    render(<FilePane file={file} onSaved={() => {}} ask={stripe} onAskDone={onAskDone} />);

    expect(await screen.findByRole("heading", { name: "Your agent needs a value" })).toBeTruthy();
    expect(screen.getByText(/Stripe test checkout/)).toBeTruthy();
    // The rest of the file stays out of view.
    expect(document.body.textContent).not.toContain("OTHER_SECRET");
    // The card says where the value goes.
    const form = screen.getByRole("form", { name: "Your agent needs a value" });
    expect(form.textContent).toContain("lensdrop");
    expect(form.textContent).toContain(".env.local");

    const value = screen.getByLabelText("Value for STRIPE_SECRET_KEY");
    await waitFor(() => expect(document.activeElement).toBe(value));
    fireEvent.change(value, { target: { value: "sk_test_1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save value" }));

    await waitFor(() => expect(holder.saved).toHaveLength(1));
    expect(await decryptBlob(holder.dek!, holder.saved[0]!.blob)).toBe("A=1\nOTHER_SECRET=hidden\nSTRIPE_SECRET_KEY=sk_test_1\n");
    expect(await screen.findByText("STRIPE_SECRET_KEY is saved")).toBeTruthy();
    expect(onAskDone).toHaveBeenCalledOnce();
  });

  it("takes several keys, says which already have a value, and keeps waiting for a skipped one", async () => {
    await storedText("POLAR_PRODUCT_ID=old\n");
    const onAskDone = vi.fn();
    render(
      <FilePane
        file={file}
        onSaved={() => {}}
        ask={{ fileId: "f1", names: ["POLAR_ACCESS_TOKEN", "POLAR_PRODUCT_ID"], reason: null, from: "https://polar.sh/dashboard" }}
        onAskDone={onAskDone}
      />,
    );

    expect(await screen.findByRole("heading", { name: "Your agent needs 2 values" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Get them from polar\.sh/ }).getAttribute("href")).toBe("https://polar.sh/dashboard");
    expect(screen.getByText("Replaces the current value")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Value for POLAR_PRODUCT_ID"), { target: { value: "prod 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save value" }));

    await waitFor(() => expect(holder.saved).toHaveLength(1));
    expect(await decryptBlob(holder.dek!, holder.saved[0]!.blob)).toBe("POLAR_PRODUCT_ID='prod 2'\n");
    // The page stays up for the one still missing.
    expect(await screen.findByRole("heading", { name: "Your agent still needs 1 value" })).toBeTruthy();
    // The saved key keeps its place in the card, ticked.
    expect(screen.getByText("POLAR_PRODUCT_ID")).toBeTruthy();
    expect(screen.getByText("Saved")).toBeTruthy();
    expect(screen.queryByLabelText("Value for POLAR_PRODUCT_ID")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Value for POLAR_ACCESS_TOKEN")));
    expect(onAskDone).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Value for POLAR_ACCESS_TOKEN"), { target: { value: "polar_at_1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save value" }));
    await waitFor(() => expect(holder.saved).toHaveLength(2));
    expect(await decryptBlob(holder.dek!, holder.saved[1]!.blob)).toBe("POLAR_PRODUCT_ID='prod 2'\nPOLAR_ACCESS_TOKEN=polar_at_1\n");
    expect(await screen.findByText("2 values are saved")).toBeTruthy();
    expect(onAskDone).toHaveBeenCalledOnce();
  });

  it("opens the whole file on request, with the ask above it", async () => {
    await storedText("A=1\n");
    render(<FilePane file={file} onSaved={() => {}} ask={stripe} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open file" }));
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(screen.getByText(/Type its value below/)).toBeTruthy();
    expect(screen.queryByLabelText("Value for STRIPE_SECRET_KEY")).toBeNull();
  });

  it("can't save to a file this person can only read", async () => {
    await storedText("A=1\n");
    render(<FilePane file={{ ...file, access: "read" }} onSaved={() => {}} ask={stripe} />);
    expect(await screen.findByText("Someone with write access has to add these.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save value" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("FilePane Cmd+S from the table", () => {
  const file = { id: "fs", name: ".env", projectId: "p1", project: "p", workspace: "w", environment: null };
  let offsetParent: PropertyDescriptor | undefined;

  beforeAll(() => {
    // Saves straight away, without the review dialog.
    const store = new Map([["klef:confirm-save-review", "off"]]);
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    // happy-dom does no layout, so nothing has an offsetParent; the pane in
    // view is the one with one.
    offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetParent");
    Object.defineProperty(HTMLElement.prototype, "offsetParent", {
      configurable: true,
      get: () => document.body,
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    if (offsetParent) Object.defineProperty(HTMLElement.prototype, "offsetParent", offsetParent);
  });

  async function openTable(text: string) {
    const { encryptBlob } = await import("../../shared/crypto.ts");
    holder.current = { id: "v0", blob: await encryptBlob(holder.dek!, text), createdAt: "then" };
    render(<FilePane file={file} onSaved={() => {}} />);
    const textarea = await screen.findByPlaceholderText(/Paste your config/i);
    await waitFor(() => expect((textarea as HTMLTextAreaElement).value).toBe(text));
    return textarea;
  }

  function showTable() {
    const tab = screen.getByRole("tab", { name: /^table$/i });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
  }

  it("saves the cell being edited along with earlier edits", async () => {
    const textarea = await openTable("A=1\nB=1\n");
    fireEvent.change(textarea, { target: { value: "A=2\nB=1\n" } });
    showTable();
    const b = await screen.findByLabelText("Value for B");
    b.focus();
    fireEvent.change(b, { target: { value: "NEW_SECRET" } });
    fireEvent.keyDown(b, { key: "s", metaKey: true });

    await waitFor(() => expect(holder.saved).toHaveLength(1));
    expect(await decryptBlob(holder.dek!, holder.saved[0]!.blob)).toBe("A=2\nB=NEW_SECRET\n");
  });

  it("saves when the cell being edited is the only change", async () => {
    await openTable("A=1\nB=1\n");
    showTable();
    const b = await screen.findByLabelText("Value for B");
    b.focus();
    fireEvent.change(b, { target: { value: "NEW_SECRET" } });
    fireEvent.keyDown(b, { key: "s", ctrlKey: true });

    await waitFor(() => expect(holder.saved).toHaveLength(1));
    expect(await decryptBlob(holder.dek!, holder.saved[0]!.blob)).toBe("A=1\nB=NEW_SECRET\n");
  });
});
