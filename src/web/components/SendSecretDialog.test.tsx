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
    uploadSend: vi.fn(async () => ({ id: "s", expiresAt: new Date(Date.now() + 86_400_000).toISOString() })),
  };
});

const { SendSecretDialog } = await import("./SendSecretDialog.tsx");
const { listSends } = await import("../sends-api.ts");

afterEach(() => {
  cleanup();
  sends.list = [];
});

const dialog = () => render(<SendSecretDialog open onClose={() => {}} />);
const createButton = () => screen.getByRole("button", { name: /Create link/ });

describe("SendSecretDialog", () => {
  it("defaults to one day and one open, each said once", () => {
    dialog();
    expect(screen.getByLabelText("Expires").textContent).toContain("Expires in 1 day");
    expect(screen.getByLabelText("Opens").textContent).toContain("Opens once");
  });

  it("makes Create link the primary only once there is a secret", () => {
    dialog();
    expect(createButton().hasAttribute("disabled")).toBe(true);
    expect(createButton().className).not.toContain("bg-primary");
    fireEvent.change(screen.getByLabelText("Secret"), { target: { value: "s3cret" } });
    expect(createButton().hasAttribute("disabled")).toBe(false);
    expect(createButton().className).toContain("bg-primary");
  });

  it("won't make an open link while an asked-for passphrase is empty", () => {
    dialog();
    fireEvent.change(screen.getByLabelText("Secret"), { target: { value: "s3cret" } });
    expect(screen.queryByLabelText(/^Passphrase/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add passphrase" }));
    expect(createButton().hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Passphrase/), { target: { value: "pw" } });
    expect(createButton().hasAttribute("disabled")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.queryByLabelText(/^Passphrase/)).toBeNull();
    expect(createButton().hasAttribute("disabled")).toBe(false);
  });

  it("shows the link once made, and starts blank after Send another", async () => {
    render(<SendSecretDialog open initial={{ label: ".env.local", value: "A=1", file: ".env.local" }} onClose={() => {}} />);
    expect(screen.getByText("Send .env.local")).toBeTruthy();
    fireEvent.click(createButton());
    const link = (await screen.findByLabelText("Your link")) as HTMLInputElement;
    expect(link.value).toMatch(/\/s\/.+#.+/);
    expect(screen.getByText(/^Opens once, until /)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send another" }));
    expect(screen.getByText("Send a secret")).toBeTruthy();
    expect((screen.getByLabelText("Secret") as HTMLTextAreaElement).value).toBe("");
  });

  it("keeps what was typed while looking at Sent links", async () => {
    dialog();
    fireEvent.change(screen.getByLabelText("Secret"), { target: { value: "s3cret" } });
    fireEvent.click(screen.getByRole("button", { name: "Sent links" }));
    await screen.findByText("Nothing sent yet. Links you create show here.");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect((screen.getByLabelText("Secret") as HTMLTextAreaElement).value).toBe("s3cret");
  });

  it("offers to try again when the sent links don't load", async () => {
    vi.mocked(listSends).mockRejectedValueOnce(new Error("offline"));
    dialog();
    fireEvent.click(screen.getByRole("button", { name: "Sent links" }));
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Nothing sent yet. Links you create show here.")).toBeTruthy();
  });

  it("says an empty Sent list in one line", async () => {
    dialog();
    fireEvent.click(screen.getByRole("button", { name: "Sent links" }));
    expect(await screen.findByText("Nothing sent yet. Links you create show here.")).toBeTruthy();
  });

  it("lists a waiting link with what is left and a named Revoke", async () => {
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
    fireEvent.click(screen.getByRole("button", { name: "Sent links" }));
    expect(await screen.findByRole("button", { name: "Revoke Secret sent just now" })).toBeTruthy();
    expect(screen.getByText("Expires in 22 hours, 2 of 3 opens left")).toBeTruthy();
  });
});
