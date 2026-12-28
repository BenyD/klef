// The UI check: the rules in src/web/styles/DESIGN.md that a grep can hold.
// Runs in CI (`pnpm check:ui`, and as a unit test) over src/web/**/*.tsx,
// except the DesignLab (which shows the rules, broken ones included), and
// over marketing.css for the type, spacing and icon scales. The
// primitives in components/ui/ define the tokens, so only the icon rules
// hold there.
//
// A line that has to break a rule says why on the line above:
//   // ui-check: allow (reason)
// or, inside JSX, {/* ui-check: allow (reason) */}.

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface Violation {
  file: string;
  line: number;
  rule: string;
  text: string;
}

interface Rule {
  id: string;
  pattern: RegExp;
  why: string;
  /** Also holds inside the primitives in components/ui/. */
  primitives?: true;
}

// Class-string rules: each matches a token DESIGN.md forbids.
const RULES: readonly Rule[] = [
  {
    id: "arbitrary-text-size",
    pattern: /\btext-\[[\d.]/,
    why: "an arbitrary font size; use the type scale (text-xs to text-2xl)",
  },
  {
    id: "responsive-text-size",
    pattern: /(?:^|[\s"'`])(?:[a-z-]+:)*(?:max-|min-)?(?:sm|md|lg|xl|2xl):(?:[a-z-]+:)*text-(?:xs|sm|base|lg|[2-9]?xl)\b/,
    why: "type keeps its size at every breakpoint; text fields use field-type",
  },
  {
    id: "text-base",
    pattern: /\btext-base\b/,
    why: "16px is not in the type scale; text fields use field-type",
  },
  {
    id: "arbitrary-radius",
    pattern: /\brounded(?:-[a-z]+)?-\[/,
    why: "an arbitrary radius; use rounded-md / -lg / -xl",
  },
  {
    id: "muted-text-opacity",
    pattern: /\btext-muted-foreground\/\d/,
    why: "opacity on muted text drops it below 4.5:1; use text-muted-foreground",
  },
  {
    id: "muted-fill-opacity",
    pattern: /\bbg-muted\/\d/,
    why: "an opacity step on muted; use bg-muted-subtle",
  },
  {
    id: "spacing-step",
    // 10px stays legal sideways (px-2.5): it is a control's text inset.
    pattern: /(?<![\w-])-?(?:gap(?:-[xy])?|space-[xy]|[pm][ytb]?)-(?:2\.5|3\.5)(?![\w.])|(?<![\w-])-?(?:gap(?:-[xy])?|space-[xy]|[pm][xytblrse]?)-(?:(?:3\.5|7|9|11)(?![\w.])|\[)/,
    why: "off the spacing scale; use the step for the relationship (2, 3, 4, 5, 6, 8, 10)",
  },
  {
    id: "hand-drawn-edge",
    pattern: /\bring-foreground\/10\b/,
    why: "only floating primitives wear a ring; a surface on the page takes `border`",
  },
  {
    id: "icon-size",
    pattern: /\bsize-3\.5\b/,
    why: "icons are 16px (size-4), 12px (size-3) or 20px (size-5)",
    primitives: true,
  },
  {
    id: "icon-size-tiny",
    // Not in the primitives, where 10px is a tooltip's arrow or an avatar's dot.
    pattern: /\bsize-2\.5\b/,
    why: "icons are 16px (size-4), 12px (size-3) or 20px (size-5)",
  },
  {
    id: "transition-all",
    pattern: /\btransition-all\b/,
    why: "use transition-interactive or name the properties",
  },
  {
    id: "tracking-tight",
    pattern: /\btracking-tight(?:er)?\b/,
    why: "headings get their tracking from the base layer",
  },
];

const ALLOW = "ui-check: allow";

/** Blanks comments (keeping line breaks) so a rule named in prose doesn't count. */
function stripComments(source: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, " ");
  return source
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[\s;{}()])\/\/[^\n]*/g, (m, lead: string) => lead + blank(m.slice(lead.length)));
}

/** The opening tag starting at `start` (a `<`), up to its closing `>`. */
function openingTag(source: string, start: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start + 1; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return source.slice(start, i + 1);
  }
  return source.slice(start);
}

/** Checks one file's source. `file` is only used in the report. */
export function checkUiSource(
  file: string,
  source: string,
  { primitive = false }: { primitive?: boolean } = {},
): Violation[] {
  const raw = source.split("\n");
  const code = stripComments(source);
  const lines = code.split("\n");
  const allowed = (i: number) =>
    raw[i]?.includes(ALLOW) || (i > 0 && raw[i - 1]?.includes(ALLOW));
  const out: Violation[] = [];

  lines.forEach((line, i) => {
    if (allowed(i)) return;
    for (const rule of RULES) {
      if (primitive && !rule.primitives) continue;
      if (rule.pattern.test(line)) {
        out.push({ file, line: i + 1, rule: rule.id, text: `${raw[i]!.trim()}  (${rule.why})` });
      }
    }
  });

  // Lucide exports most icons under two or three names; one icon, one name.
  for (const m of code.matchAll(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/g)) {
    for (const n of m[1]!.matchAll(/(?<!\bas\s+)\b(\w+Icon|Lucide\w+|MoreHorizontal|Loader2)\b/g)) {
      const lineIndex = code.slice(0, m.index + m[0].indexOf("{") + 1 + n.index).split("\n").length - 1;
      if (allowed(lineIndex)) continue;
      out.push({
        file,
        line: lineIndex + 1,
        rule: "icon-name",
        text: `${n[1]}  (import the icon by its plain name: Check, X, Ellipsis, LoaderCircle)`,
      });
    }
  }
  if (primitive) return out.sort((a, b) => a.line - b.line);

  // A raw <button> brings no focus style of its own: it needs focus-ring
  // (or focus-ring-inset), directly or through a class constant in the file.
  const ringConsts = new Set<string>();
  for (const m of code.matchAll(/const ([A-Za-z_$][\w$]*)\s*=\s*[^;]*?focus-ring/g)) {
    ringConsts.add(m[1]!);
  }
  for (const m of code.matchAll(/<button(?=[\s>/])/g)) {
    const tag = openingTag(code, m.index);
    if (/\bfocus-ring\b/.test(tag)) continue;
    // A bare element handed to a primitive (render={<button />}) takes the
    // primitive's classes, focus included.
    const bare = /^<button[^{}]*\/>$/.test(tag.replace(/\s+/g, " "));
    if (bare && /render=\{\s*$/.test(code.slice(0, m.index))) continue;
    if ([...ringConsts].some((name) => new RegExp(`\\b${name}\\b`).test(tag))) continue;
    const lineIndex = code.slice(0, m.index).split("\n").length - 1;
    if (allowed(lineIndex)) continue;
    out.push({
      file,
      line: lineIndex + 1,
      rule: "button-focus",
      text: `${raw[lineIndex]!.trim()}  (a raw <button> needs focus-ring or focus-ring-inset; or use Button/IconButton)`,
    });
  }
  return out.sort((a, b) => a.line - b.line);
}

/** Checks the marketing stylesheet: type from its tokens, spacing and icons on the scale. */
export function checkCssSource(file: string, source: string): Violation[] {
  const raw = source.split("\n");
  const lines = source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).split("\n");
  const out: Violation[] = [];
  let selector = "";
  lines.forEach((line, i) => {
    if (line.includes("{")) selector = line;
    if (raw[i]!.includes(ALLOW) || (i > 0 && raw[i - 1]!.includes(ALLOW))) return;
    const report = (rule: string, why: string) =>
      out.push({ file, line: i + 1, rule, text: `${raw[i]!.trim()}  (${why})` });
    const decl = /^\s*([\w-]+):\s*([^;]+);/.exec(line);
    if (!decl) return;
    const [, prop, value] = decl as unknown as [string, string, string];

    // em is a size relative to its text, such as inline code.
    if (prop === "font-size" && !/^var\(--m-text-[\w-]+\)$|^[\d.]+em$/.test(value)) {
      report("css-text-size", "a font size outside the scale; use var(--m-text-...)");
    }
    if (/^(?:margin|padding|gap|row-gap|column-gap)(?:-|$)/.test(prop)) {
      // 1 and 2px are optical, 6 and 10px a control's own insets.
      const off = [...value.matchAll(/([\d.]+)px/g)]
        .map((m) => Number(m[1]))
        .filter((n) => n % 4 !== 0 && ![1, 2, 6, 10].includes(n));
      if (off.length > 0) report("css-spacing-step", "off the 4px grid (6 and 10px only inside a control)");
    }
    if (/(?:\bsvg|\.m-arrow)\s*\{/.test(selector) && /^(?:width|height)$/.test(prop) && !/^(?:12|16|20)px$/.test(value)) {
      report("css-icon-size", "icons are 16px, 12px or 20px");
    }
  });
  return out;
}

const ROOT = path.resolve(import.meta.dirname, "..");
const WEB = path.join(ROOT, "src", "web");
const PRIMITIVES = path.join(WEB, "components", "ui") + path.sep;
const MARKETING_CSS = path.join(WEB, "styles", "marketing.css");
const LAB = path.join(WEB, "components", "DesignLab.tsx");

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return tsxFiles(full);
    return name.endsWith(".tsx") && !name.endsWith(".test.tsx") ? [full] : [];
  });
}

/** Every violation in src/web, paths relative to the repo. */
export function checkUi(): Violation[] {
  const relative = (f: string) => path.relative(ROOT, f).split(path.sep).join("/");
  const components = tsxFiles(WEB)
    .filter((f) => f !== LAB)
    .flatMap((f) =>
      checkUiSource(relative(f), readFileSync(f, "utf8"), {
        primitive: f.startsWith(PRIMITIVES),
      }),
    );
  return [...components, ...checkCssSource(relative(MARKETING_CSS), readFileSync(MARKETING_CSS, "utf8"))];
}

// Run directly (pnpm check:ui), not when a test imports it.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const found = checkUi();
  for (const v of found) console.error(`${v.file}:${v.line}  ${v.rule}  ${v.text}`);
  if (found.length > 0) {
    console.error(`\n${found.length} UI check ${found.length === 1 ? "failure" : "failures"}. See src/web/styles/DESIGN.md.`);
    process.exit(1);
  }
  console.log("UI check passed.");
}
