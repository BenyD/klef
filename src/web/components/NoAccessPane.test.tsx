// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { NoAccessPane } from "./NoAccessPane.tsx";

afterEach(cleanup);

describe("NoAccessPane", () => {
  it("names the environment the person is kept out of, and who to ask", () => {
    render(<NoAccessPane file={{ name: ".env.production", environment: "production" }} />);
    expect(screen.getByText("You don't have access to production")).toBeTruthy();
    expect(screen.getByText(/Ask a team admin if you need it/)).toBeTruthy();
  });

  it("falls back to the file name for a file with no environment", () => {
    render(<NoAccessPane file={{ name: ".env.secrets", environment: null }} />);
    expect(screen.getByText("You don't have access to .env.secrets")).toBeTruthy();
  });
});
