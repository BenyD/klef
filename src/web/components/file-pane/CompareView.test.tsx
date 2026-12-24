// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CompareAgainstSelect } from "./CompareView.tsx";

afterEach(cleanup);

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const history = [
  { id: "v3-id", createdAt: hoursAgo(1), isCurrent: true },
  { id: "v2-id", createdAt: hoursAgo(5), isCurrent: false },
  { id: "v1-id", createdAt: hoursAgo(9), isCurrent: false },
];
const compare = { id: "v1-id", createdAt: hoursAgo(9), text: "A=1\n" };

describe("CompareAgainstSelect", () => {
  it("names the current version", () => {
    render(<CompareAgainstSelect compare={compare} againstId={null} history={history} onChoose={() => {}} />);
    expect(screen.getByRole("combobox").textContent).toMatch(/^Current/);
  });

  it("names an older version by its time, never its id", () => {
    render(<CompareAgainstSelect compare={compare} againstId="v2-id" history={history} onChoose={() => {}} />);
    expect(screen.getByRole("combobox").textContent).toMatch(/^5 hours ago/);
  });
});
