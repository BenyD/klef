// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EnvCodeEditor } from "./EnvCodeEditor.tsx";

afterEach(cleanup);

const numbers = () =>
  [...document.querySelectorAll("[aria-hidden=true] .tabular-nums")].map((n) => n.textContent);

describe("EnvCodeEditor line numbers", () => {
  it("numbers every line, blank ones and the last empty one included", () => {
    render(<EnvCodeEditor value={"A=1\n\nB=2\n"} onChange={() => {}} />);
    expect(numbers()).toEqual(["1", "2", "3", "4"]);
  });

  it("keeps the numbers out of the text that is edited and copied", () => {
    render(<EnvCodeEditor value={"A=1\nB=2"} onChange={() => {}} />);
    expect(screen.getByRole("textbox")).toHaveProperty("value", "A=1\nB=2");
  });

  it("shows none over an empty file's placeholder", () => {
    render(<EnvCodeEditor value="" onChange={() => {}} placeholder="KEY=value" />);
    expect(numbers()).toEqual([]);
  });
});
