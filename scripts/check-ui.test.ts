import { describe, expect, it } from "vitest";
import { checkCssSource, checkUi, checkUiSource } from "./check-ui.ts";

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

  it("keeps spacing on the scale and rings on floating primitives", () => {
    for (const cls of ["gap-2.5", "p-2.5", "md:py-2.5", "-mt-3.5", "pt-7", "@2xl:pt-7", "px-9", "p-[3px]", "gap-x-11"]) {
      expect(rules(`<div className="${cls}" />`), cls).toEqual(["spacing-step"]);
    }
    expect(rules(`<div className="ring-1 ring-foreground/10" />`)).toEqual(["hand-drawn-edge"]);
    // On the scale, a control's 10px text inset, and sizes that aren't spacing.
    expect(rules(`<div className="gap-1.5 px-2.5 pl-2.5 p-5 py-10 pl-12 h-7 size-9 top-3.5" />`)).toEqual([]);
  });

  it("keeps icons to three sizes and one name each", () => {
    expect(rules(`<Search className="size-3.5" />`)).toEqual(["icon-size"]);
    expect(rules(`<Pencil className="size-2.5" />`)).toEqual(["icon-size-tiny"]);
    expect(rules(`<Search className="size-4" /><X className="size-3" /><Lock className="size-5" />`)).toEqual([]);

    expect(rules(`import { CheckIcon, X } from "lucide-react";`)).toEqual(["icon-name"]);
    expect(rules(`import {\n  X,\n  MoreHorizontal,\n} from "lucide-react";`)).toEqual(["icon-name"]);
    // An alias that dodges a global, and other packages' names, are fine.
    expect(rules(`import { Check, Image as ImageIcon } from "lucide-react";`)).toEqual([]);
    expect(rules(`import { WorkspaceIcon } from "./WorkspaceIcon.tsx";`)).toEqual([]);

    // The primitives answer to the icon rules and nothing else here.
    const primitive = (s: string) => checkUiSource("x.tsx", s, { primitive: true }).map((v) => v.rule);
    expect(primitive(`<div className="[&>svg]:size-3.5 rounded-[4px] ring-foreground/10 size-2.5" />`)).toEqual(["icon-size"]);
    expect(primitive(`import { XIcon } from "lucide-react";`)).toEqual(["icon-name"]);
  });

  it("holds the marketing stylesheet to its scales", () => {
    const css = (source: string) => checkCssSource("x.css", source).map((v) => v.rule);
    expect(css(".a {\n  font-size: 14px;\n}")).toEqual(["css-text-size"]);
    expect(css(".a {\n  font-size: clamp(30px, 4vw, 44px);\n}")).toEqual(["css-text-size"]);
    expect(css(".a {\n  font-size: var(--m-text-sm);\n}\n.a code {\n  font-size: 0.86em;\n}")).toEqual([]);

    expect(css(".a {\n  padding: 18px 22px;\n}")).toEqual(["css-spacing-step"]);
    expect(css(".a {\n  margin-top: -7px;\n}")).toEqual(["css-spacing-step"]);
    expect(css(".a {\n  gap: 6px;\n  padding: 0 10px;\n  margin: 0 auto 12px;\n  height: 30px;\n}")).toEqual([]);
    expect(css(".a {\n  padding-block: clamp(64px, 8vw, 104px);\n}")).toEqual([]);

    expect(css(".a svg {\n  width: 14px;\n  height: 16px;\n}")).toEqual(["css-icon-size"]);
    // The next rule's box isn't an icon, comments don't count, and an exception says why.
    expect(css(".a svg {\n  width: 16px;\n}\n.b {\n  width: 14px;\n}")).toEqual([]);
    expect(css("/* once\n  font-size: 14px;\n*/")).toEqual([]);
    expect(css(".logo svg {\n  /* ui-check: allow (a logo) */\n  width: 22px;\n}")).toEqual([]);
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
