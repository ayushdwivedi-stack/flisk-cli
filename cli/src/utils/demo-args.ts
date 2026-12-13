// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { PROJECT_TEMPLATES } from "./project-templates.js";

/** Root options that take a value, so the value is not mistaken for a subcommand. */
const VALUE_OPTIONS = new Set(["--template", "--dir", "--project"]);

/**
 * Every root option the one-command flow reads (its own flags plus the root program's globals).
 * Anything else, such as `--dry-run`, is refused so the demo never starts by surprise (#4487).
 */
const KNOWN_OPTIONS = new Set([
  ...VALUE_OPTIONS,
  "-h",
  "--help",
  "--keep",
  "--reset",
  "-y",
  "--yes",
  "--no-docker",
  "--verbose",
  "-v",
  "--version",
]);

export interface DemoRootOptions {
  template?: string;
  /** Destination directory passed via `--dir <path>` (or the deprecated `--project` alias). */
  dir?: string;
  /** Deprecated alias for `dir`, kept populated during the deprecation window. */
  project?: string;
  /** True when the caller passed the deprecated `--project` alias for the demo destination. */
  usedDeprecatedProject?: boolean;
  keep: boolean;
  /** Remove the demo folders recorded under ~/.flisk, then exit without starting a demo. */
  reset?: boolean;
  help: boolean;
  yes: boolean;
  /** Set when `--dir` (or `--project`) is present but its value cannot be a directory. */
  projectError?: string;
  /** The first root option the one-command flow does not know, without any `=value`. */
  unknownOption?: string;
  /** The first extra positional argument in a demo or reset invocation. */
  unexpectedOperand?: string;
}

/**
 * Reads the root options of the one-command flow: `flisk <template> [options]` and
 * `flisk --template <name> [options]`. Scanning stops at a subcommand or at `--`, so
 * `flisk run x -- tool --template=y` never starts the demo. Once `--reset` is read, extra
 * operands are recorded and scanning continues up to `--` so help can still take precedence.
 */
export function parseDemoRootOptions(argv: string[]): DemoRootOptions {
  const result: DemoRootOptions = { keep: false, reset: false, help: false, yes: false };
  const args = argv.slice(2);
  let index = 0;
  let sawDir = false;
  let sawProject = false;

  const first = args[0];
  if (first && !first.startsWith("-") && first in PROJECT_TEMPLATES) {
    result.template = first;
    index = 1;
  }

  for (; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) break;
    if (arg === "--") {
      if (result.reset || result.template === "demo") result.unexpectedOperand ??= args[index + 1];
      break;
    }
    if (!arg.startsWith("-")) {
      if (!result.reset && result.template !== "demo") break; // a subcommand owns the rest
      result.unexpectedOperand ??= arg;
      continue;
    }
    const equals = arg.indexOf("=");
    const name = equals === -1 ? arg : arg.slice(0, equals);
    if (!KNOWN_OPTIONS.has(name) && result.unknownOption === undefined) {
      result.unknownOption = name;
    }
    if (name === "-h" || name === "--help") result.help = true;
    else if (name === "--keep") result.keep = true;
    else if (name === "--reset") result.reset = true;
    else if (name === "--yes" || name === "-y") result.yes = true;
    else if (VALUE_OPTIONS.has(name)) {
      let value: string | undefined;
      if (equals !== -1) value = arg.slice(equals + 1);
      else {
        value = args[index + 1];
        // A following flag means the value is missing, not that the flag is the value.
        if (value !== undefined && !value.startsWith("-")) index += 1;
        else if (value?.startsWith("-")) value = "";
      }
      if (name === "--template") {
        if (!result.template && value) result.template = value;
      } else {
        const flag: "--dir" | "--project" = name === "--dir" ? "--dir" : "--project";
        if (flag === "--dir") sawDir = true;
        else {
          sawProject = true;
          result.usedDeprecatedProject = true;
        }
        result.dir = value;
        result.project = value;
        result.projectError = projectDestinationError(value, flag);
      }
    }
  }
  if (sawDir && sawProject && !result.projectError) {
    result.projectError = "Use --dir <path> instead of passing both --dir and --project.";
  }
  return result;
}

/** Why a `--dir` (or deprecated `--project`) value cannot be used as a directory, or undefined when it can. */
export function projectDestinationError(
  value: string | undefined,
  flag: "--dir" | "--project" = "--dir",
): string | undefined {
  if (value === undefined || value.trim() === "") {
    return `${flag} needs a directory, for example ${flag}=my-stack.`;
  }
  if (value.startsWith("-")) {
    return `${flag} "${value}" looks like an option, not a directory.`;
  }
  if (value.includes("\0")) return `${flag} contains an invalid character.`;
  return undefined;
}

/**
 * Ports to look at for this project's Tilt: the one set in the environment, the one a
 * previous `flisk up` saved, then the default range.
 */
export function tiltWatchPorts(
  saved: number | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): number[] {
  const configured = Number.parseInt(env.TILT_PORT ?? "", 10);
  const ports = [configured, saved ?? Number.NaN];
  for (let offset = 0; offset < 10; offset += 1) ports.push(10350 + offset);
  return [...new Set(ports.filter((port) => Number.isInteger(port) && port > 0 && port < 65536))];
}
