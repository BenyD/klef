// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthPage } from "./AuthPage.tsx";

const signInWithGoogle = vi.hoisted(() => vi.fn());
const signInWithGitHub = vi.hoisted(() => vi.fn());
const signInWithPasskey = vi.hoisted(() => vi.fn());
const passkeyAutofillAvailable = vi.hoisted(() => vi.fn(async () => false));
vi.mock("../auth.ts", () => ({
  signInWithGoogle,
  signInWithGitHub,
  signInWithPasskey,
  passkeyAutofillAvailable,
}));

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  passkeyAutofillAvailable.mockImplementation(async () => false);
});

function renderPage() {
  render(
    <MemoryRouter>
      <AuthPage />
    </MemoryRouter>,
  );
}

describe("AuthPage", () => {
  it("offers Google, GitHub, and passkey sign-in and nothing else", () => {
    renderPage();
    expect(
      screen.getByRole("button", { name: "Continue with Google" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Continue with GitHub" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Sign in with a passkey" }),
    ).toBeTruthy();
    // No email/password form and no separate sign-up mode.
    expect(document.querySelector("form")).toBeNull();
    expect(document.querySelector("input")).toBeNull();
    expect(screen.queryByRole("button", { name: /create/i })).toBeNull();
  });

  it("links the terms and privacy policy", () => {
    renderPage();
    expect(screen.getByRole("link", { name: "Terms" }).getAttribute("href")).toBe(
      "/terms",
    );
    expect(
      screen.getByRole("link", { name: "Privacy Policy" }).getAttribute("href"),
    ).toBe("/privacy");
  });

  it("starts the Google OAuth flow with the return path", () => {
    signInWithGoogle.mockResolvedValue({});
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    expect(signInWithGoogle).toHaveBeenCalledWith("/app");
  });

  it("starts the GitHub OAuth flow with the return path", () => {
    signInWithGitHub.mockResolvedValue({});
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Continue with GitHub" }));
    expect(signInWithGitHub).toHaveBeenCalledWith("/app");
  });

  it("stays quiet when the passkey prompt is dismissed", async () => {
    // simplewebauthn reports a dismissed prompt as a NotAllowedError
    // passthrough; that's a user choice, not an error to show.
    signInWithPasskey.mockResolvedValue({
      error: {
        code: "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY",
        message: "Auth cancelled",
      },
    });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Sign in with a passkey" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Sign in with a passkey" }),
      ).toBeTruthy(),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows real passkey failures in an alert", async () => {
    signInWithPasskey.mockResolvedValue({
      error: { code: "ERROR_INVALID_RP_ID", message: "Auth cancelled" },
    });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Sign in with a passkey" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Auth cancelled");
  });

  it("says so and re-enables the options when the server refuses a sign-in", async () => {
    // The auth client resolves with { error } instead of throwing.
    signInWithGoogle.mockResolvedValue({ data: null, error: { status: 500 } });
    renderPage();
    const google = screen.getByRole("button", { name: "Continue with Google" });
    fireEvent.click(google);
    expect(
      await screen.findByText("Couldn't start Google sign-in. Try again in a moment."),
    ).toBeTruthy();
    await waitFor(() => expect(google.hasAttribute("disabled")).toBe(false));
    expect(
      screen.getByRole("button", { name: "Continue with GitHub" }).hasAttribute("disabled"),
    ).toBe(false);
  });

  describe("passkey autofill", () => {
    it("offers saved passkeys from a webauthn field, and signs in when one is picked", async () => {
      passkeyAutofillAvailable.mockImplementation(async () => true);
      let pick!: (r: { error: null }) => void;
      signInWithPasskey.mockImplementation(() => new Promise((r) => (pick = r)));
      renderPage();
      const field = await screen.findByRole("textbox", { name: /saved passkey/i });
      expect(field.getAttribute("autocomplete")).toBe("username webauthn");
      await waitFor(() => expect(signInWithPasskey).toHaveBeenCalledWith({ autoFill: true }));
      pick({ error: null });
      // Signed in: nothing more is asked.
      await waitFor(() => expect(signInWithPasskey).toHaveBeenCalledTimes(1));
    });

    it("lets the button replace the waiting request, and ignores the replaced one", async () => {
      passkeyAutofillAvailable.mockImplementation(async () => true);
      const settle: Array<(r: { error: { code: string } | null }) => void> = [];
      signInWithPasskey.mockImplementation(() => new Promise((r) => settle.push(r)));
      renderPage();
      await waitFor(() => expect(signInWithPasskey).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByRole("button", { name: "Sign in with a passkey" }));
      expect(signInWithPasskey).toHaveBeenLastCalledWith();
      // The replaced autofill request settles as aborted: no error, no new request.
      settle[0]!({ error: { code: "ERROR_CEREMONY_ABORTED" } });
      await Promise.resolve();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(signInWithPasskey).toHaveBeenCalledTimes(2);
    });

    it("has no field where the browser can't offer passkeys", async () => {
      renderPage();
      await waitFor(() => expect(passkeyAutofillAvailable).toHaveBeenCalled());
      expect(document.querySelector("input")).toBeNull();
      expect(signInWithPasskey).not.toHaveBeenCalled();
    });
  });
});
