import { describe, expect, it } from "vitest";
import { effectiveEnvLabel, envLabel, envTag, environmentChoices } from "./env-meta.ts";

describe("envLabel", () => {
  it("capitalizes presets", () => {
    expect(envLabel("production")).toBe("Production");
  });

  it("shows custom labels as typed", () => {
    expect(envLabel("staging")).toBe("staging");
  });
});

describe("envTag", () => {
  it("stays quiet when the name already says it", () => {
    expect(envTag(".env.production", "production")).toBeNull();
    expect(envTag(".env.production", null)).toBeNull();
  });

  it("labels a plain name given an environment", () => {
    expect(envTag(".env", "production")).toBe("Production");
  });
});

describe("effectiveEnvLabel", () => {
  it("falls back to the environment the name implies", () => {
    expect(effectiveEnvLabel(".env.production", null)).toBe("Production");
    expect(effectiveEnvLabel("secrets.env", null)).toBeNull();
  });
});

describe("environmentChoices", () => {
  const checked = (r: ReturnType<typeof environmentChoices>) => r.choices.filter((c) => c.checked).map((c) => c.label);

  it("checks the environment the name implies, once, and marks it", () => {
    const r = environmentChoices(".env.production", null);
    expect(r.current).toBe("Production");
    expect(checked(r)).toEqual(["Production"]);
    expect(r.choices.find((c) => c.fromName)?.label).toBe("Production");
    // Picking it again just follows the name.
    expect(r.choices.find((c) => c.label === "Production")?.value).toBeNull();
    expect(r.choices.find((c) => c.label === "Development")?.value).toBe("development");
  });

  it("treats a label equal to the name's as following the name, as a team file is stored", () => {
    expect(checked(environmentChoices(".env.production", "production"))).toEqual(["Production"]);
  });

  it("checks an explicit override instead of the name", () => {
    expect(checked(environmentChoices(".env.local", "production"))).toEqual(["Production"]);
  });

  it("offers staging when the name says it, and None when the name says nothing", () => {
    expect(environmentChoices(".env.staging", null).choices.map((c) => c.label)).toContain("Staging");
    const plain = environmentChoices(".env", null);
    expect(checked(plain)).toEqual(["None"]);
    expect(plain.current).toBeNull();
  });

  it("lists a custom label as itself", () => {
    const r = environmentChoices(".env", "qa-eu");
    expect(r.custom).toBe("qa-eu");
    expect(checked(r)).toEqual([]);
  });
});
