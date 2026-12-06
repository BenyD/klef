// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SendSummary } from "../../shared/api-types.ts";

const sends: { list: SendSummary[] } = { list: [] };
vi.mock("../sends-api.ts", async () => {
  const shared = await import("../../shared/send.ts");
  return {
    DEFAULT_SEND_EXPIRY: shared.DEFAULT_SEND_EXPIRY,
    SEND_EXPIRY_OPTIONS: shared.SEND_EXPIRY_OPTIONS,
    listSends: vi.fn(async () => ({ sends: sends.list, next: null })),
    revokeSend: vi.fn(async () => ({})),
    uploadSend: vi.fn(),
  };
});

const { SendSecretDialog } = await import("./SendSecretDialog.tsx");

afterEach(() => {
  cleanup();
  sends.list = [];
});

const dialog = () => render(<SendSecretDialog open onClose={() => {}} />);
const createButton = () => screen.getByRole("button", { name: /Create link/ });

describe("SendSecretDialog", () => {
  it("defaults to one day and one open, in two compact choices", () => {
    dialog();
    expect(screen.getByLabelText("Expires").textContent).toContain("In 1 day");
    expect(screen.getByLabelText("Opens").textContent).toContain("Once");
    // The summary is one line under the button, tied to it.
    expect(screen.getByText(/^Opens once, until /)).toBeTruthy();
    expect(createButton().getAttribute("aria-describedby")).toBe("send-summary");
  });

  it("makes Create link the primary only once there is a secret", () => {
    dialog();
    expect(createButton().hasAttribute("disabled")).toBe(true);
    expect(createButton().className).not.toContain("bg-primary");
    fireEvent.change(screen.getByLabelText(/^Secret/), { target: { value: "s3cret" } });
    expect(createButton().hasAttribute("disabled")).toBe(false);
    expect(createButton().className).toContain("bg-primary");
  });

  it("keeps the passphrase folded away until asked for", () => {
    dialog();
    expect(screen.queryByLabelText("Passphrase")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add a passphrase" }));
    fireEvent.change(screen.getByLabelText("Passphrase"), { target: { value: "pw" } });
    expect(screen.getByText(/with a passphrase$/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.queryByLabelText("Passphrase")).toBeNull();
    expect(screen.queryByText(/with a passphrase$/)).toBeNull();
  });

  it("says an empty Sent list in one line", async () => {
    dialog();
    fireEvent.click(screen.getByRole("tab", { name: "Sent" }));
    expect(await screen.findByText("Nothing sent yet. Links you create show here.")).toBeTruthy();
  });

  it("lists a waiting link on one line with what is left and a named Revoke", async () => {
    const soon = new Date(Date.now() + 22 * 3_600_000 + 60_000).toISOString();
    sends.list = [
      {
        id: "s1",
        state: "waiting",
        createdAt: new Date().toISOString(),
        expiresAt: soon,
        openedAt: null,
        views: 3,
        viewsLeft: 2,
        passphrase: false,
      } as SendSummary,
    ];
    dialog();
    fireEvent.click(screen.getByRole("tab", { name: "Sent" }));
    expect(await screen.findByRole("button", { name: "Revoke A secret" })).toBeTruthy();
    expect(screen.getByText("Expires in 22 hours, 2 of 3 opens left")).toBeTruthy();
  });
});
