// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CliAuthorize, type CliAuthorizeApi } from "./CliAuthorize.tsx";

afterEach(cleanup);

// A stand-in server. With no vault yet nothing is offered to unlock; with one
// (fake material: these tests never seal), the unlock path shows. The seal
// itself is lib/cli-unlock.ts's to test.
function standIn(withVault: boolean | "passkey-only" | "both" = false) {
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), {
      headers: { "content-type": "application/json" },
    });
  const fetch = vi.fn(async (path: string, init?: RequestInit) =>
    path.includes("/pending/")
      ? json({
          ok: true,
          userCode: "WXYZ-2345",
          label: "macOS on bens-macbook",
          publicJwk: {},
        })
      : json({ ok: true, body: init?.body }),
  );
  const api = {
    fetch,
    vault: async () =>
      withVault === "passkey-only" || withVault === "both"
        ? {
            exists: true,
            hasPassphrase: withVault === "both",
            keyMaterial: { kdfParams: null, wrappedDek: null },
            passkeyWraps: [{ passkeyId: "p", credentialId: "c", prfSalt: "s", wrappedDek: {} }],
          }
        : withVault
          ? { exists: true, keyMaterial: {}, passkeyWraps: [] }
          : { exists: false, keyMaterial: null, passkeyWraps: [] },
    prf: () => Promise.reject(new Error("unused")),
  } as unknown as CliAuthorizeApi;
  return { api, fetch };
}

function open(code = "WXYZ-2345", withVault: boolean | "passkey-only" | "both" = false) {
  const { api, fetch } = standIn(withVault);
  render(
    <MemoryRouter initialEntries={[`/cli?code=${code}`]}>
      <CliAuthorize userId="u" api={api} />
    </MemoryRouter>,
  );
  return fetch;
}

describe("CliAuthorize", () => {
  it("shows the code with its device and the check to make", async () => {
    open();
    expect(await screen.findByText("WXYZ-2345")).toBeTruthy();
    expect(screen.getByText("macOS on bens-macbook")).toBeTruthy();
    expect(
      screen.getByText("Check it matches your terminal."),
    ).toBeTruthy();
  });

  it("approves and says what happens next in the terminal", async () => {
    const fetch = open();
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Terminal connected")).toBeTruthy();
    expect(screen.getByText(/ask for your passphrase/)).toBeTruthy();
    const body = JSON.parse(String(fetch.mock.calls.at(-1)?.[1]?.body));
    expect(body).toMatchObject({ userCode: "WXYZ-2345", deny: false });
  });

  it("denies without signing the terminal in", async () => {
    const fetch = open();
    fireEvent.click(await screen.findByRole("button", { name: "Deny" }));
    expect(await screen.findByText("Request denied")).toBeTruthy();
    const body = JSON.parse(String(fetch.mock.calls.at(-1)?.[1]?.body));
    expect(body).toMatchObject({ deny: true, sealedVaultKey: null });
  });

  it("unlocks by default, with a quiet way to sign in only", async () => {
    const fetch = open("WXYZ-2345", true);
    const approve = await screen.findByRole("button", {
      name: "Approve and unlock",
    });
    // Unlocking needs the passphrase before it can be approved.
    expect(approve.hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("switch")).toBeNull();

    // Nothing else competes with the buttons until it is asked for.
    expect(screen.queryByText(/shared computer/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Other options" }));
    // The passphrase is this account's only way, so there is none to switch to.
    expect(screen.queryByRole("menuitem", { name: /^Use your/ })).toBeNull();
    fireEvent.click(await screen.findByRole("menuitem", { name: /shared computer.*passphrase every time/i }));
    expect(await screen.findByText("Terminal connected")).toBeTruthy();
    const body = JSON.parse(String(fetch.mock.calls.at(-1)?.[1]?.body));
    expect(body).toMatchObject({ deny: false, sealedVaultKey: null });
  });

  it("offers only the passkey for a vault with no passphrase", async () => {
    const fetch = open("WXYZ-2345", "passkey-only");
    const approve = await screen.findByRole("button", { name: "Approve and unlock" });
    expect(approve.hasAttribute("disabled")).toBe(false);
    expect(screen.queryByPlaceholderText("Vault passphrase")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Other options" }));
    const shared = await screen.findByRole("menuitem", { name: /shared computer.*stays locked/i });
    expect(screen.queryByRole("menuitem", { name: "Use your passphrase" })).toBeNull();
    fireEvent.click(shared);
    expect(await screen.findByText("Terminal connected")).toBeTruthy();
    expect(screen.getByText(/approve another klef login/)).toBeTruthy();
    const body = JSON.parse(String(fetch.mock.calls.at(-1)?.[1]?.body));
    expect(body).toMatchObject({ deny: false, sealedVaultKey: null });
  });

  it("switches between the passkey and the passphrase", async () => {
    open("WXYZ-2345", "both");
    fireEvent.click(await screen.findByRole("button", { name: "Other options" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Use your passphrase" }));
    expect(await screen.findByLabelText("Vault passphrase")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Other options" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Use your passkey" }));
    expect(screen.queryByLabelText("Vault passphrase")).toBeNull();
  });

  it("asks for the code when the link carries none", () => {
    render(
      <MemoryRouter initialEntries={["/cli"]}>
        <CliAuthorize userId="u" api={standIn().api} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Enter the code your terminal printed.")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Continue" }).hasAttribute("disabled"),
    ).toBe(true);
  });
});
