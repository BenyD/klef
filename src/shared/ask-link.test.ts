import { describe, expect, it } from "vitest";
import {
  MAX_ASK_NAMES,
  MAX_ASK_REASON,
  applyAskValues,
  askAnswered,
  askLinkPath,
  askRawValue,
  cleanAskFrom,
  cleanAskReason,
  parseAskLink,
} from "./ask-link.ts";
import { parseEnvText } from "./env-table.ts";

describe("the klef ask link", () => {
  it("round-trips a file, a name and a reason", () => {
    const path = askLinkPath({ fileId: "f-1", names: ["STRIPE_SECRET_KEY"], reason: "Stripe & co", from: null });
    expect(path).toBe("/app?file=f-1&ask=STRIPE_SECRET_KEY&reason=Stripe+%26+co");
    expect(parseAskLink(new URL(path, "https://klef.sh").searchParams)).toEqual({
      fileId: "f-1",
      names: ["STRIPE_SECRET_KEY"],
      reason: "Stripe & co",
      from: null,
    });
  });

  it("carries several names and where to get them", () => {
    const path = askLinkPath({
      fileId: "f",
      names: ["POLAR_ACCESS_TOKEN", "POLAR_WEBHOOK_SECRET"],
      reason: null,
      from: "https://polar.sh/dashboard/settings",
    });
    expect(path).toBe(
      "/app?file=f&ask=POLAR_ACCESS_TOKEN%2CPOLAR_WEBHOOK_SECRET&from=https%3A%2F%2Fpolar.sh%2Fdashboard%2Fsettings",
    );
    expect(parseAskLink(new URL(path, "https://klef.sh").searchParams)).toEqual({
      fileId: "f",
      names: ["POLAR_ACCESS_TOKEN", "POLAR_WEBHOOK_SECRET"],
      reason: null,
      from: "https://polar.sh/dashboard/settings",
    });
  });

  it("drops repeated names", () => {
    expect(parseAskLink(new URLSearchParams("file=f&ask=A,B,A"))?.names).toEqual(["A", "B"]);
  });

  it("leaves the reason out when there is none", () => {
    expect(askLinkPath({ fileId: "f", names: ["A"], reason: "  ", from: null })).toBe("/app?file=f&ask=A");
  });

  it("ignores a link without a file, with too many names, or with a name that isn't a variable name", () => {
    const many = Array.from({ length: MAX_ASK_NAMES + 1 }, (_, i) => `K${i}`).join(",");
    for (const q of ["ask=A", "file=f", "file=f&ask=", "file=f&ask=A,", "file=f&ask=1A", "file=f&ask=A%3DB", `file=f&ask=${"A".repeat(129)}`, `file=f&ask=${many}`]) {
      expect(parseAskLink(new URLSearchParams(q)), q).toBeNull();
    }
  });
});

describe("the reason shown above the editor", () => {
  it("is one line with no control characters", () => {
    expect(cleanAskReason("Stripe\ntest\u001b[31m checkout\u2028now")).toBe("Stripe test [31m checkout now");
  });

  it("is capped, and missing when empty", () => {
    expect([...cleanAskReason("é".repeat(500))!]).toHaveLength(MAX_ASK_REASON);
    expect(cleanAskReason(" \n ")).toBeNull();
    expect(cleanAskReason(undefined)).toBeNull();
  });
});

describe("where to get the values", () => {
  it("is an https link and nothing else", () => {
    expect(cleanAskFrom("https://dashboard.stripe.com/apikeys")).toBe("https://dashboard.stripe.com/apikeys");
    for (const bad of ["http://x.dev", "javascript:alert(1)", "file:///etc/passwd", "https://a:b@x.dev", "stripe", "", `https://x.dev/${"a".repeat(300)}`, 5]) {
      expect(cleanAskFrom(bad), String(bad)).toBeNull();
    }
  });
});

describe("a typed value, written into the file", () => {
  it("stays bare when it can, and is quoted when it must be", () => {
    expect(askRawValue("sk_test_123")).toBe("sk_test_123");
    expect(askRawValue("  postgres://u:p@h:5432/db?x=1  ")).toBe("'postgres://u:p@h:5432/db?x=1'");
    expect(askRawValue("a b #c")).toBe("'a b #c'");
    expect(askRawValue(`it's "x"\\`)).toBe(`"it's \\"x\\"\\\\"`);
  });

  it("reads back as what was typed", () => {
    for (const value of ["sk_test_123", "a b #c", "x=y&z", `it's "x"`, "$HOME"]) {
      const [line] = parseEnvText(applyAskValues("", { K: value }));
      expect(line?.kind === "entry" && line.value, value).toBe(askRawValue(value));
    }
  });
});

describe("setting the asked-for keys", () => {
  it("rewrites a key's last assignment, appends a new one, and touches nothing else", () => {
    const before = "# Stripe\nA=1\nKEY=old\n\n# Other\nKEY=older\n";
    expect(applyAskValues(before, { KEY: "new", B: "two" })).toBe("# Stripe\nA=1\nKEY=old\n\n# Other\nKEY=new\nB=two\n");
  });

  it("skips empty values", () => {
    expect(applyAskValues("A=1\n", { B: "  ", C: "" })).toBe("A=1\n");
  });
});

describe("whether a file answers the ask", () => {
  it("needs the key's last assignment to have a value", () => {
    expect(askAnswered("A=1\nKEY=sk\n", "KEY")).toBe(true);
    expect(askAnswered("A=1\n", "KEY")).toBe(false);
    for (const empty of ["KEY=", "KEY=''", 'KEY=""', "KEY=   "]) {
      expect(askAnswered(`${empty}\n`, "KEY"), empty).toBe(false);
    }
    expect(askAnswered("KEY=sk\nKEY=\n", "KEY")).toBe(false);
    expect(askAnswered("# KEY=sk\n", "KEY")).toBe(false);
  });
});
