// SPDX-License-Identifier: AGPL-3.0-or-later

/** Names in a sentence: "a", "a and b", "a, b and c". */
export function listNames(names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
