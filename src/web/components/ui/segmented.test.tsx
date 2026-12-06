// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Moon } from "lucide-react";
import { Segmented, SegmentedItem } from "./segmented.tsx";
import { TooltipProvider } from "./tooltip.tsx";

afterEach(cleanup);

describe("Segmented", () => {
  it("presses one item and reports the new value", () => {
    const onValueChange = vi.fn();
    render(
      <Segmented aria-label="Show" value="all" onValueChange={onValueChange}>
        <SegmentedItem value="all">All keys</SegmentedItem>
        <SegmentedItem value="missing" count={3}>
          Missing
        </SegmentedItem>
      </Segmented>,
    );
    const all = screen.getByRole("button", { name: "All keys" });
    const missing = screen.getByRole("button", { name: /Missing/ });
    expect(all.getAttribute("aria-pressed")).toBe("true");
    expect(missing.getAttribute("aria-pressed")).toBe("false");
    expect(missing.textContent).toContain("3");
    fireEvent.click(missing);
    expect(onValueChange).toHaveBeenCalledWith("missing");
  });

  it("never empties: pressing the pressed item keeps it", () => {
    const onValueChange = vi.fn();
    render(
      <Segmented aria-label="Show" value="all" onValueChange={onValueChange}>
        <SegmentedItem value="all">All keys</SegmentedItem>
        <SegmentedItem value="missing">Missing</SegmentedItem>
      </Segmented>,
    );
    fireEvent.click(screen.getByRole("button", { name: "All keys" }));
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("allows no item pressed, and names icon-only items", () => {
    render(
      <TooltipProvider>
        <Segmented aria-label="Theme" value={null} onValueChange={() => {}}>
          <SegmentedItem value="dark" label="Dark">
            <Moon />
          </SegmentedItem>
        </Segmented>
      </TooltipProvider>,
    );
    const dark = screen.getByRole("button", { name: "Dark" });
    expect(dark.getAttribute("aria-pressed")).toBe("false");
  });
});
