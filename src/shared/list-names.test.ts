import { expect, it } from "vitest";
import { listNames } from "./list-names.ts";

it("lists names the way a sentence does", () => {
  expect(listNames([])).toBe("");
  expect(listNames(["development"])).toBe("development");
  expect(listNames(["development", "staging"])).toBe("development and staging");
  expect(listNames(["a", "b", "c"])).toBe("a, b and c");
});
