// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandChip } from "./CommandChip.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("CommandChip", () => {
  it("copies the command and says so, then settles back", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<CommandChip command="klef login" />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy klef login" }));
    });
    expect(writeText).toHaveBeenCalledWith("klef login");
    expect(screen.getByText("Copied")).toBeTruthy();

    await act(async () => {
      vi.advanceTimersByTime(1600);
    });
    expect(screen.queryByText("Copied")).toBeNull();
  });
});
