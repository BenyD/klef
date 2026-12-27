// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSend, sendFileText } from "../../shared/send.ts";
import { SendOpenPage } from "./SendOpenPage.tsx";
import type { OpenedSend, SendStatus, SendStatusResult } from "../sends-api.ts";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

const waiting = (over: Partial<SendStatus> = {}) => async (): Promise<SendStatusResult> => ({
  ok: true,
  status: { expiresAt: new Date(Date.now() + 3 * 3600_000).toISOString(), viewsLeft: 1, passphrase: false, ...over },
});

function visit(
  id: string,
  fragmentKey: string | null,
  open: (id: string) => Promise<OpenedSend>,
  status: (id: string) => Promise<SendStatusResult> = waiting(),
) {
  window.history.replaceState(null, "", `/s/${id}${fragmentKey ? `#${fragmentKey}` : ""}`);
  render(
    <MemoryRouter initialEntries={[`/s/${id}`]}>
      <Routes>
        <Route path="/s/:id" element={<SendOpenPage open={open} status={status} />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("SendOpenPage", () => {
  it("fetches nothing until Reveal, clears the key from the address bar once opened, and decrypts in the browser", async () => {
    const { stored, fragmentKey } = await createSend("sk_test_123");
    const open = vi.fn(async () => stored);
    visit(stored.id, fragmentKey, open);
    // Kept until Reveal, so a reload before it still works.
    expect(window.location.hash).toBe(`#${fragmentKey}`);
    expect(open).not.toHaveBeenCalled();

    fireEvent.click((await screen.findByRole("button", { name: "Reveal" })));
    const value = (await screen.findByLabelText("The secret")) as HTMLInputElement;
    expect(value.value).toBe("sk_test_123");
    expect(window.location.hash).toBe("");
    expect(open).toHaveBeenCalledWith(stored.id);
  });

  it("asks for the passphrase when the send has one, and says when it is wrong", async () => {
    const { stored, fragmentKey } = await createSend("with pass", { passphrase: "horse" });
    visit(stored.id, fragmentKey, async () => stored);
    fireEvent.click((await screen.findByRole("button", { name: "Reveal" })));
    const field = await screen.findByLabelText("Passphrase");
    fireEvent.change(field, { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(await screen.findByText("That passphrase does not open it. Try again.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Passphrase"), { target: { value: "horse" } });
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(((await screen.findByLabelText("The secret")) as HTMLInputElement).value).toBe("with pass");
  });

  it("explains a link without its key, and one already used", async () => {
    const { stored } = await createSend("x");
    visit(stored.id, null, async () => stored);
    expect(screen.getByRole("alert").textContent).toMatch(/missing its end/);
    // The card says what happened, not that a secret is waiting.
    expect(screen.queryByText("Someone sent you a secret")).toBeNull();
    cleanup();

    const again = await createSend("y");
    visit(again.stored.id, again.fragmentKey, async () => {
      throw new Error("This link was already opened, or it expired or was revoked.");
    });
    fireEvent.click((await screen.findByRole("button", { name: "Reveal" })));
    expect((await screen.findByRole("alert")).textContent).toMatch(/already opened/);
  });

  it("keeps the key in the link when opening fails, so it can be tried again", async () => {
    const { stored, fragmentKey } = await createSend("z");
    visit(stored.id, fragmentKey, async () => {
      throw new Error("Too many tries. Wait a minute and try again.");
    });
    fireEvent.click((await screen.findByRole("button", { name: "Reveal" })));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Too many tries/);
    expect(window.location.hash).toBe(`#${fragmentKey}`);
  });

  it("refuses a link cut short before Reveal can spend its one view", async () => {
    const { stored, fragmentKey } = await createSend("w");
    const open = vi.fn(async () => stored);
    visit(stored.id, fragmentKey.slice(0, 20), open);
    expect(screen.getByRole("alert").textContent).toMatch(/cut short/);
    expect(screen.queryByRole("button", { name: "Reveal" })).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it("says what the link allows before Reveal, and how many opens are left after", async () => {
    const { stored, fragmentKey } = await createSend("line one\nline two");
    const open = vi.fn(async () => ({ ...stored, viewsLeft: 2 }));
    visit(stored.id, fragmentKey, open, waiting({ viewsLeft: 3 }));
    expect(await screen.findByText("3 opens left")).toBeTruthy();
    expect(screen.getByText(/^Expires today at|^Expires tomorrow at/)).toBeTruthy();
    expect(open).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole("button", { name: "Reveal" }));
    const value = (await screen.findByLabelText("The secret")) as HTMLTextAreaElement;
    // Multi-line values keep their lines.
    expect(value.value).toBe("line one\nline two");
    expect(screen.getByText("This link opens 2 more times.")).toBeTruthy();
  });

  it("asks for a known passphrase before Reveal spends the view", async () => {
    const { stored, fragmentKey } = await createSend("guarded", { passphrase: "horse" });
    const open = vi.fn(async () => stored);
    visit(stored.id, fragmentKey, open, waiting({ passphrase: true }));
    const field = await screen.findByLabelText("Passphrase");
    expect(screen.getByRole("button", { name: "Reveal" }).hasAttribute("disabled")).toBe(true);
    expect(open).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "horse" } });
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    expect(((await screen.findByLabelText("The secret")) as HTMLTextAreaElement).value).toBe("guarded");
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("says a link is gone before anyone presses Reveal", async () => {
    const { stored, fragmentKey } = await createSend("late");
    const open = vi.fn(async () => stored);
    visit(stored.id, fragmentKey, open, async () => ({ ok: false, gone: true, message: "This link was already opened, or it expired or was revoked." }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/already opened/);
    expect(screen.queryByRole("button", { name: "Reveal" })).toBeNull();
    // The key stays, in case it was a mistake to check.
    expect(window.location.hash).toBe(`#${fragmentKey}`);
  });

  it("still offers Reveal when the check itself fails", async () => {
    const { stored, fragmentKey } = await createSend("offline");
    visit(stored.id, fragmentKey, async () => stored, async () => ({ ok: false, gone: false, message: "This link could not be checked." }));
    expect(await screen.findByText(/may open only once/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Reveal" }));
    expect(((await screen.findByLabelText("The secret")) as HTMLTextAreaElement).value).toBe("offline");
  });

  it("shows a sent file with its name, and offers to download it", async () => {
    const { stored, fragmentKey } = await createSend(sendFileText(".env.local", "A=1\n# note\nB=2\n"));
    visit(stored.id, fragmentKey, async () => stored);
    fireEvent.click(await screen.findByRole("button", { name: "Reveal" }));
    const contents = (await screen.findByLabelText("Contents of .env.local")) as HTMLTextAreaElement;
    expect(contents.value).toBe("A=1\n# note\nB=2\n");
    expect(screen.getByText("2 variables")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy();
  });
});
