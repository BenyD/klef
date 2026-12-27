// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { NameDialogView, type NameDialog } from "./NameDialog.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function show(submit: NameDialog["submit"]) {
  const onClose = vi.fn();
  render(
    <NameDialogView
      dialog={{ title: "Rename file", label: "File name", initial: ".env", submit }}
      onClose={onClose}
    />,
  );
  fireEvent.change(screen.getByLabelText("File name"), { target: { value: ".env.production" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  return onClose;
}

it("says why a name was refused, and stays open on what was typed", async () => {
  const error = vi.spyOn(toast, "error").mockReturnValue("t");
  const onClose = show(() => Promise.reject(new Error("Create it as a new file instead.")));
  await waitFor(() => expect(error).toHaveBeenCalledWith("Create it as a new file instead."));
  expect(onClose).not.toHaveBeenCalled();
  expect((screen.getByLabelText("File name") as HTMLInputElement).value).toBe(".env.production");
  await waitFor(() =>
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false),
  );
});

it("closes once the name is saved", async () => {
  const submit = vi.fn(() => Promise.resolve());
  const onClose = show(submit);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(submit).toHaveBeenCalledWith({ name: ".env.production", framework: null, icon: null });
});
