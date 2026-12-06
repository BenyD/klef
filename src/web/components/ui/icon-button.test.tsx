// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MoreHorizontal, Trash2 } from "lucide-react";
import { IconButton } from "./icon-button.tsx";
import { TooltipProvider } from "./tooltip.tsx";
import { DropdownMenu, DropdownMenuTrigger } from "./dropdown-menu.tsx";

afterEach(cleanup);

describe("IconButton", () => {
  it("is named by its label, never a native title", () => {
    const onClick = vi.fn();
    render(
      <TooltipProvider>
        <IconButton label="Delete API_KEY" onClick={onClick}>
          <Trash2 />
        </IconButton>
      </TooltipProvider>,
    );
    const button = screen.getByRole("button", { name: "Delete API_KEY" });
    expect(button.getAttribute("title")).toBeNull();
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("works as a menu trigger's render", () => {
    render(
      <TooltipProvider>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <IconButton label="More actions">
                <MoreHorizontal />
              </IconButton>
            }
          />
        </DropdownMenu>
      </TooltipProvider>,
    );
    const trigger = screen.getByRole("button", { name: "More actions" });
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
  });
});
