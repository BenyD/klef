import {
  ENVIRONMENTS,
  isPresetEnvironment,
  type PresetEnvironment,
} from "../../shared/api-types.ts";
import {
  effectiveEnvironment,
  environmentFromName,
  environmentWorthShowing,
} from "../../shared/env-from-name.ts";

// Environments are text, never colour. A file's name usually says its
// environment already (.env.local, .env.production), so the UI only prints
// one when it adds something: see environmentWorthShowing. Colour-coding
// was dropped on purpose: red read as an error, and a dot per file was noise
// on names that already said it.

/** Display labels for the preset environments. */
export const ENV_LABELS: Record<PresetEnvironment, string> = {
  development: "Development",
  preview: "Preview",
  production: "Production",
};

/** Display label for any environment: presets capitalized, custom as typed. */
export function envLabel(environment: string): string {
  return isPresetEnvironment(environment)
    ? ENV_LABELS[environment]
    : environment;
}

/**
 * The environment label to print next to a file, or null when its name
 * already says it (or nothing is set).
 */
export function envTag(name: string, environment: string | null): string | null {
  const shown = environmentWorthShowing(name, environment);
  return shown ? envLabel(shown) : null;
}

/**
 * The environment a file stands for, as a display label: its explicit one,
 * else the one its name implies. For search and grouping, where "production"
 * should find .env.production even though nothing labels it.
 */
export function effectiveEnvLabel(
  name: string,
  environment: string | null,
): string | null {
  const env = effectiveEnvironment(name, environment);
  return env ? envLabel(env) : null;
}

/** One choice in a file's Environment submenu. */
export interface EnvironmentChoice {
  label: string;
  /** What to store: null means "follow the name", for the one it implies. */
  value: string | null;
  /** The environment the file stands for now. */
  checked: boolean;
  /** The one its name implies. */
  fromName: boolean;
}

/**
 * A file's Environment submenu: one check on the environment it stands for,
 * whether set or implied by its name, so there is no separate "Auto" that
 * says the same thing twice. Picking the name's environment goes back to
 * following the name. A custom label set on the file is listed as itself.
 */
export function environmentChoices(name: string, environment: string | null): {
  current: string | null;
  choices: EnvironmentChoice[];
  custom: string | null;
} {
  const inferred = environmentFromName(name);
  const effective = effectiveEnvironment(name, environment);
  const named: string[] = [...ENVIRONMENTS];
  if (inferred && !named.includes(inferred)) named.push(inferred);
  const choices: EnvironmentChoice[] = named.map((env) => ({
    label: envLabel(env).replace(/^./, (c) => c.toUpperCase()),
    value: env === inferred ? null : env,
    checked: effective === env,
    fromName: env === inferred,
  }));
  // A name that implies nothing can be left with no environment.
  if (!inferred) choices.push({ label: "None", value: null, checked: effective === null, fromName: false });
  const custom = effective && !named.includes(effective) ? effective : null;
  return { current: effective ? envLabel(effective) : null, choices, custom };
}
