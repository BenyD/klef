import { describe, expect, it } from "vitest";
import { checkUi, checkUiSource } from "./check-ui.ts";

const rules = (source: string) => checkUiSource("x.tsx", source).map((v) => v.rule);

describe("the UI check", () => {
  it("passes on src/web", () => {
    expect(checkUi().map((v) => `${v.file}:${v.line} ${v.rule}`)).toEqual([]);
  });

  it("catches the tokens DESIGN.md rules out", () => {
    expect(rules(`<p className="text-[11px]" />`)).toEqual(["arbitrary-text-size"]);
    expect(rules(`<div className="rounded-[3px]" />`)).toEqual(["arbitrary-radius"]);
    expect(rules(`<div className="rounded-t-[6px]" />`)).toEqual(["arbitrary-radius"]);
    expect(rules(`<p className="text-muted-foreground/70" />`)).toEqual(["muted-text-opacity"]);
    expect(rules(`<div className="bg-muted/40" />`)).toEqual(["muted-fill-opacity"]);
    expect(rules(`<div className="transition-all" />`)).toEqual(["transition-all"]);
    expect(rules(`<h2 className="tracking-tight" />`)).toEqual(["tracking-tight"]);
    expect(rules(`<p className="text-xs md:text-sm" />`)).toEqual(["responsive-text-size"]);
    expect(rules(`<p className="max-sm:text-lg" />`)).toEqual(["responsive-text-size"]);
    expect(rules(`<input className="text-base" />`)).toEqual(["text-base"]);
    // Neighbours that are fine.
    expect(rules(`<p className="sm:text-left md:text-muted-foreground field-type" />`)).toEqual([]);
    expect(rules(`<p className="text-xs bg-muted-subtle text-muted-foreground transition-interactive" />`)).toEqual([]);
  });

  it("ignores rules named in comments", () => {
    expect(rules(`// never transition-all\n{/* or text-[11px] */}\n/* rounded-[2px] */`)).toEqual([]);
  });

  it("wants focus-ring on a raw button", () => {
    expect(rules(`<button type="button" className="h-7">x</button>`)).toEqual(["button-focus"]);
    expect(rules(`<button\n  type="button"\n  className="focus-ring h-7"\n>x</button>`)).toEqual([]);
    expect(rules(`<button className="focus-ring-inset">x</button>`)).toEqual([]);
    // Through a class constant in the same file.
    expect(rules(`const ACTION = "focus-ring underline";\n<button className={ACTION}>x</button>`)).toEqual([]);
    // Handed to a primitive, which brings its own.
    expect(rules(`<Trigger render={<button type="button" />} />`)).toEqual([]);
    // Or said why on the line above.
    expect(rules(`// ui-check: allow (styled elsewhere)\n<button className="m-btn">x</button>`)).toEqual([]);
  });
});
