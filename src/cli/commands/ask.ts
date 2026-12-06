// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFile } from "node:fs/promises";
import { flagValue, hasFlag, type ParsedArgs } from "../args.ts";
import { parseLockAfter } from "../agent-protocol.ts";
import { requireConfig, requireVault, unlockedVault } from "../common.ts";
import { openBrowser } from "../device-login.ts";
import { command } from "../invocation.ts";
import { apiBaseUrl } from "../paths.ts";
import { requireAccess, resolveTarget } from "../resolve.ts";
import { requireApi } from "../session.ts";
import { rawValueOf } from "../set-key.ts";
import { recordSynced } from "../sync-state.ts";
import { cmd, CliError, done, emit, note, say, style, uiMode } from "../ui.ts";
import { pullTarget } from "./pull.ts";
import { localTarget, writeKey } from "./set.ts";
import {
  askAnswered,
  askLinkPath,
  cleanAskFrom,
  cleanAskReason,
  isAskName,
  MAX_ASK_NAMES,
} from "../../shared/ask-link.ts";
import { vaultFiles } from "../vault-files.ts";

/** How long `ask` waits by default. */
export const ASK_TIMEOUT_MINUTES = 15;

/** The longest `--timeout`: long enough to step away, short enough to notice. */
export const ASK_MAX_TIMEOUT_MINUTES = 60;

/** How often it looks at the vault while it waits. */
const POLL_MS = 3000;

/** What `ask` reaches outside itself for; tests stand these in. */
export interface AskDeps {
  open: (url: string) => void;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  prompt?: (question: string) => Promise<string>;
}

export const defaultAskDeps: AskDeps = {
  open: openBrowser,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: Date.now,
};

/**
 * Ask the user for secrets this directory needs, without them passing through
 * whatever ran klef.
 *
 * Built for coding agents: an agent that needs STRIPE_SECRET_KEY runs this
 * instead of asking the user to paste the key into chat. klef opens a page in
 * the web app that shows only the keys asked for, the agent's reason and
 * where to get them; the user types the values and saves, which writes a new
 * version of the vault file. klef watches the vault and, as each key gets a
 * value, sets that one key in the local file (the same edit `klef set`
 * makes). It exits 0 once every key is set. The values are never printed.
 *
 * Reading the saved version takes the vault key, so this needs the device
 * unlocked, which the agent needs anyway to use the values with `klef run`.
 */
export async function ask(
  args: ParsedArgs,
  env: NodeJS.ProcessEnv,
  cwd: string,
  deps: AskDeps = defaultAskDeps,
): Promise<number> {
  const names = [...new Set(args.positionals)];
  if (names.length === 0) {
    throw new CliError("usage", "Name the variables; the user enters the values in the browser.", {
      next: [command('ask API_KEY --reason "what it is for"')],
    });
  }
  if (names.length > MAX_ASK_NAMES) {
    throw new CliError("usage", `Ask for up to ${MAX_ASK_NAMES} variables at a time.`);
  }
  for (const name of names) {
    if (!isAskName(name)) throw new CliError("usage", `"${name}" is not a variable name.`);
  }

  const timeoutText = flagValue(args, "timeout");
  const minutes =
    timeoutText === null ? ASK_TIMEOUT_MINUTES : parseLockAfter(timeoutText, ASK_MAX_TIMEOUT_MINUTES);
  if (minutes === null) {
    throw new CliError("usage", `--timeout takes a time like 5m, up to ${ASK_MAX_TIMEOUT_MINUTES}m.`);
  }
  const reasonFlag = flagValue(args, "reason");
  if (hasFlag(args, "reason") && reasonFlag === null) throw new CliError("usage", "--reason needs some words.");
  const reason = cleanAskReason(reasonFlag);
  const fromFlag = flagValue(args, "from");
  const from = cleanAskFrom(fromFlag);
  if (hasFlag(args, "from") && from === null) {
    throw new CliError("usage", "--from takes an https link, like the provider's API keys page.");
  }

  const config = await requireConfig(cwd);
  const target = localTarget(config, flagValue(args, "file"), cwd);
  const api = await requireApi(env);
  const tree = await api.tree();
  const resolved = requireAccess(resolveTarget(tree, pullTarget(config, target.file)));
  // Before anything opens: if the vault is locked here, say so now, not
  // after the user has typed the values.
  const cipher = await unlockedVault(await requireVault(api), env, deps.prompt);
  const files = vaultFiles(api, tree, cipher);

  const start = await api.currentVersion(resolved.fileId);
  const startText = start.version ? await files.decrypt(start.version) : "";
  const before = new Map(names.map((name) => [name, rawValueOf(startText, name)]));

  const url = `${apiBaseUrl(env)}${askLinkPath({ fileId: resolved.fileId, names, reason, from })}`;
  const listed = names.join(", ");
  // On stderr even under --json: the person has to see it while this waits,
  // and an agent relays it if the browser did not open.
  if (uiMode().json || uiMode().quiet) console.error(`Set ${listed} in your browser: ${url}`);
  else {
    say(`${names.map((n) => style.bold(n)).join(", ")} ${names.length === 1 ? "is" : "are"} needed${reason ? ` (${reason})` : ""}.`);
    say(`Set ${names.length === 1 ? "it" : "them"} in your browser, not in chat: ${style.cyan(url)}`);
    say(style.dim(`  Waiting up to ${minutes} minutes for ${resolved.fileName} to be saved...`));
  }
  if (!hasFlag(args, "no-open")) deps.open(url);

  // Wait for saved versions that give each key a value (a new one, if it
  // had one before). Keys can arrive in different saves.
  const deadline = deps.now() + minutes * 60_000;
  let seen = start.version?.id ?? null;
  const found = new Map<string, string>();
  let last: { versionId: string; text: string } | null = null;
  while (found.size < names.length && deps.now() < deadline) {
    await deps.sleep(POLL_MS);
    const { version } = await api.currentVersion(resolved.fileId);
    if (!version || version.id === seen) continue;
    seen = version.id;
    const text = await files.decrypt(version);
    for (const name of names) {
      if (found.has(name)) continue;
      const raw = rawValueOf(text, name);
      if (raw !== null && askAnswered(text, name) && raw !== before.get(name)) {
        found.set(name, raw);
        last = { versionId: version.id, text };
      }
    }
  }
  const missing = names.filter((n) => !found.has(n));
  if (found.size === 0 || !last) {
    throw new CliError("timed_out", `${listed} ${names.length === 1 ? "wasn't" : "weren't"} saved in time. Nothing was written here.`, {
      hint: "Check with the user, then ask again. Don't ask for the values in chat.",
      next: [command(`ask ${names.join(" ")}`)],
      data: { filled: [], missing },
    });
  }

  // A local file that isn't here is left alone: creating one with just these
  // keys would look like a file that lost the rest. `pull` writes the whole one.
  const local = await readFile(target.absolute, "utf8").catch(() => null);
  const keys: { name: string; added: boolean | null }[] = [];
  for (const [name, raw] of found) {
    keys.push({ name, added: local !== null ? (await writeKey(target.absolute, name, raw, cwd)).added : null });
  }
  const filled = keys.map((k) => k.name).join(", ");
  if (local !== null) {
    // Matching the vault byte for byte is matching it: record that, so
    // `status` and `sync` read the file as in sync.
    if ((await readFile(target.absolute, "utf8")) === last.text) {
      await recordSynced(env, [{ file: target.absolute, versionId: last.versionId }]);
    }
  }

  if (missing.length > 0) {
    throw new CliError(
      "timed_out",
      `${missing.join(", ")} ${missing.length === 1 ? "wasn't" : "weren't"} saved in time. ` +
        `${filled} ${keys.length === 1 ? "is" : "are"} set${local !== null ? ` in ${target.shown}` : " in the vault"}.`,
      {
        hint: "Check with the user, then ask for the rest. Don't ask for the values in chat.",
        next: [command(`ask ${missing.join(" ")}`)],
        data: { filled: keys.map((k) => k.name), missing },
      },
    );
  }

  if (local !== null) done(`${filled} ${keys.length === 1 ? "is" : "are"} set in the vault and in ${target.shown}`);
  else {
    done(`${filled} ${keys.length === 1 ? "is" : "are"} set in the vault (${resolved.fileName})`);
    note(`${target.shown} isn't here, so it was left alone. ${cmd(command("pull"), true)} writes it.`);
  }
  note(`Use ${keys.length === 1 ? "it" : "them"} without reading ${keys.length === 1 ? "it" : "them"}: ${cmd(command("run -- <command>"), true)}`);
  emit({
    name: names[0],
    names,
    file: target.file,
    path: target.shown,
    local: local !== null ? "written" : "skipped",
    added: keys[0]!.added,
    keys,
    version: last.versionId,
  });
  return 0;
}
