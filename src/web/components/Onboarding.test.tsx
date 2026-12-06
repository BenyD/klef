// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VaultContext, type VaultContextValue } from "../vault-context.ts";
import { Onboarding } from "./Onboarding.tsx";

afterEach(cleanup);

// happy-dom has no ResizeObserver; the step viewport measures its content.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

function setup() {
  const vault = {
    runSetup: vi.fn(async () => "KLEF-RECOVERY-KEY"),
    finishSetup: vi.fn(),
  };
  render(
    <MemoryRouter>
      <VaultContext.Provider value={vault as unknown as VaultContextValue}>
        <Onboarding email="me@example.com" />
      </VaultContext.Provider>
    </MemoryRouter>,
  );
  return vault;
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("Onboarding", () => {
  it("opens on the passphrase form, with who is signed in", () => {
    setup();
    expect(screen.getByLabelText("Passphrase")).toBeTruthy();
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(screen.getByText("me@example.com")).toBeTruthy();
  });

  it("confirms a matching passphrase as it is typed", () => {
    setup();
    type("Passphrase", "Correct-Horse-42");
    type("Type it again", "Correct-Horse-4");
    expect(screen.queryByText("Passphrases match")).toBeNull();
    type("Type it again", "Correct-Horse-42");
    expect(screen.getByText("Passphrases match")).toBeTruthy();
  });

  it("creates the vault, then gates entry on saving the recovery key", async () => {
    const vault = setup();
    type("Passphrase", "Correct-Horse-42");
    type("Type it again", "Correct-Horse-42");
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));

    await waitFor(() => expect(screen.getByText("2 of 2")).toBeTruthy());
    expect(vault.runSetup).toHaveBeenCalledWith("Correct-Horse-42");

    const enter = screen.getByRole("button", { name: /Enter Klef/ });
    expect(enter.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByText("I've saved my recovery key"));
    expect(enter.hasAttribute("disabled")).toBe(false);
    fireEvent.click(enter);
    expect(vault.finishSetup).toHaveBeenCalled();
  });

  it("does not create the vault when the passphrases differ", () => {
    const vault = setup();
    type("Passphrase", "Correct-Horse-42");
    type("Type it again", "something-else");
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
    expect(vault.runSetup).not.toHaveBeenCalled();
    expect(screen.getByText("Passphrases don't match")).toBeTruthy();
  });
});
