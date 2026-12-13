// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

/**
 * Reading and validating `.flisk/project.json`, plus the one-question
 * orchestration check built on it (`isTiltfileOrchestration`).
 *
 * This is a leaf module on purpose: the runtime commands that only need to
 * know "does this project wrap its own Tiltfile?" (`restart`, `doctor`)
 * import from here instead of the 1,500-line generation engine in
 * `template-engine.ts`, which re-exports these symbols for its other callers.
 * Keep it that way: nothing in here may import the generator.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import type { ProjectConfig, RepoConfig } from "../types/index.js";
import { PROJECT_JSON } from "../utils/constants.js";
import { ConfigInvalidError, NotInProjectError } from "../utils/errors.js";
import { PROJECT_FEATURES } from "../utils/project-features.js";

/**
 * Type guard to validate if an unknown value is a valid ProjectConfig.
 *
 * NOTE: The `as` assertions below are INTENTIONAL and SAFE:
 * - We've already verified `typeof value === 'object'` and `value !== null`
 * - TypeScript doesn't automatically narrow `{}` to `Record<string, unknown>`
 * - Each assertion is immediately followed by property type checks
 * - This pattern is standard for deep object validation in type guards
 */
/** One project.json field that has the wrong type, as `normalizeProjectConfig` found it. */
export type ProjectConfigProblem = { field: string; expected: string; got: unknown };

export type NormalizedProjectConfig =
  | { ok: true; config: ProjectConfig }
  | { ok: false; problems: ProjectConfigProblem[]; problem: ProjectConfigProblem };

const PHASE_NAMES = ["pre_alpha", "alpha", "beta", "out_of_scope"] as const;

/**
 * The phase table a project.json without `phases` (or legacy `stacks`) falls back to (#119). It is
 * the same table `flisk project --yes` writes: the core stacks enabled by default. A local-runtime
 * project.json omits the table because its phases enable stacks that cannot run locally; the
 * fallback keeps every reader working on the trimmed file, and nothing changes at runtime.
 */
export const DEFAULT_PHASES: ProjectConfig["phases"] = {
  pre_alpha: {
    name: "Pre-Alpha",
    description: "Core infrastructure and MVP services",
    enabledStacks: Object.values(PROJECT_FEATURES)
      .filter((f) => f.enabled_by_default && f.category === "core")
      .map((f) => f.name),
  },
  alpha: { name: "Alpha", description: "Essential business services", enabledStacks: [] },
  beta: { name: "Beta", description: "Extended features", enabledStacks: [] },
  out_of_scope: { name: "Out of Scope", description: "Future releases", enabledStacks: [] },
};

/**
 * The infra flags a project.json without `optional_infra` falls back to (#119): everything off
 * except `golden_image`, which is the default for a project with no Docker.
 */
export const DEFAULT_OPTIONAL_INFRA: ProjectConfig["optional_infra"] = {
  monitoring: false,
  elk: false,
  debezium: false,
  golden_image: true,
  verdaccio: false,
};

/** The discovery block a project.json without `discovery` falls back to (#119). */
export const DEFAULT_DISCOVERY: ProjectConfig["discovery"] = { paths: ["services/*/*"] };

/** A deep copy of a default block, so a caller mutating the normalized config never mutates the shared default. */
export function copyDefault<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Every part of `value` that does not have the shape of the phase table, named by field path. */
function phaseShapeProblems(
  value: unknown,
  fieldName: "enabledStacks" | "services",
  prefix: string,
): ProjectConfigProblem[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [
      {
        field: prefix,
        expected: "an object with pre_alpha, alpha, beta and out_of_scope",
        got: value,
      },
    ];
  }
  const problems: ProjectConfigProblem[] = [];
  const phases = value as Record<string, unknown>;
  for (const phaseName of PHASE_NAMES) {
    const phase = phases[phaseName];
    if (!phase || typeof phase !== "object" || Array.isArray(phase)) {
      problems.push({ field: `${prefix}.${phaseName}`, expected: "an object", got: phase });
      continue;
    }
    const stacks = (phase as Record<string, unknown>)[fieldName];
    if (!Array.isArray(stacks)) {
      problems.push({
        field: `${prefix}.${phaseName}.${fieldName}`,
        expected: "an array",
        got: stacks,
      });
    }
  }
  return problems;
}

/** `capabilities` in project.json: an object whose every value is a boolean. */
function isCapabilityMap(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.values(value).every((flag) => typeof flag === "boolean");
}

/** How a rejected project.json value is named in the error: `"services"`, `an array`, `null`. */
function describeJsonValue(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  if (typeof value === "object") return "an object";
  if (typeof value === "string") return JSON.stringify(value);
  return String(value);
}

export function normalizeProjectConfig(value: unknown): NormalizedProjectConfig {
  const problems: ProjectConfigProblem[] = [];
  const addProblem = (field: string, expected: string, got: unknown): void => {
    problems.push({ field, expected, got });
  };

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    const problem = { field: "", expected: "an object", got: value };
    return { ok: false, problems: [problem], problem };
  }

  // Safe to assert as Record after null and object type checks
  const config = value as Record<string, unknown>;

  if (typeof config.version !== "string") {
    addProblem("version", "a string", config.version);
  }

  if (!config.project || typeof config.project !== "object" || Array.isArray(config.project)) {
    addProblem("project", "an object", config.project);
  } else {
    const project = config.project as Record<string, unknown>;
    if (typeof project.name !== "string") {
      addProblem("project.name", "a string", project.name);
    } else if (project.name.length > 64 || !/^[a-z0-9][a-z0-9_-]*$/.test(project.name)) {
      // Reading an existing project.json accepts every name Docker Compose accepts for a project (lowercase letters, numbers,
      // hyphens and underscores, starting with a letter or number): `flisk import` keeps a Compose project's own name such as
      // `pl_mail` so its volume names stay stable. The stricter kebab-case rule applies where Flisk derives or asks for a name.
      addProblem(
        "project.name",
        "a Docker-compatible name (lowercase letters, numbers, hyphens and underscores, starting with a letter or number)",
        project.name,
      );
    }
    if (typeof project.version !== "string") {
      addProblem("project.version", "a string", project.version);
    }
  }

  let phases: ProjectConfig["phases"] | null = null;
  const modernProblems = phaseShapeProblems(config.phases, "enabledStacks", "phases");
  const legacyProblems =
    modernProblems.length > 0 ? phaseShapeProblems(config.stacks, "services", "stacks") : [];
  if (modernProblems.length === 0) {
    phases = config.phases as ProjectConfig["phases"];
  } else if (legacyProblems.length === 0) {
    const legacyStacks = config.stacks as NonNullable<ProjectConfig["stacks"]>;
    phases = {
      pre_alpha: {
        name: legacyStacks.pre_alpha.name,
        description: legacyStacks.pre_alpha.description,
        enabledStacks: legacyStacks.pre_alpha.services,
      },
      alpha: {
        name: legacyStacks.alpha.name,
        description: legacyStacks.alpha.description,
        enabledStacks: legacyStacks.alpha.services,
      },
      beta: {
        name: legacyStacks.beta.name,
        description: legacyStacks.beta.description,
        enabledStacks: legacyStacks.beta.services,
      },
      out_of_scope: {
        name: legacyStacks.out_of_scope.name,
        description: legacyStacks.out_of_scope.description,
        enabledStacks: legacyStacks.out_of_scope.services,
      },
    };
  } else if (config.phases === undefined && config.stacks === undefined) {
    // A local-runtime project.json omits the phase table (#119): fall back to empty phases.
    phases = copyDefault(DEFAULT_PHASES);
  } else {
    // A file that has neither shape is a `phases` problem unless it is written in the legacy `stacks` form.
    const problems =
      config.stacks !== undefined && config.phases === undefined ? legacyProblems : modernProblems;
    for (const problem of problems) addProblem(problem.field, problem.expected, problem.got);
  }

  let optionalInfra: ProjectConfig["optional_infra"] | null = null;
  if (config.optional_infra === undefined) {
    // A local-runtime project.json omits the infra flags (#119): fall back to the defaults.
    optionalInfra = copyDefault(DEFAULT_OPTIONAL_INFRA);
  } else if (
    !config.optional_infra ||
    typeof config.optional_infra !== "object" ||
    Array.isArray(config.optional_infra)
  ) {
    addProblem("optional_infra", "an object with boolean flags", config.optional_infra);
  } else {
    const optionalInfraRaw = config.optional_infra as Record<string, unknown>;
    for (const flag of ["monitoring", "elk", "debezium", "golden_image", "verdaccio"]) {
      if (typeof optionalInfraRaw[flag] !== "boolean") {
        addProblem(`optional_infra.${flag}`, "a boolean", optionalInfraRaw[flag]);
      }
    }
    optionalInfra = config.optional_infra as ProjectConfig["optional_infra"];
  }

  if (config.always_enabled_infra !== undefined) {
    if (!Array.isArray(config.always_enabled_infra)) {
      addProblem("always_enabled_infra", "an array of strings", config.always_enabled_infra);
    } else {
      for (const [index, item] of config.always_enabled_infra.entries()) {
        if (typeof item !== "string") {
          addProblem(`always_enabled_infra[${index}]`, "a string", item);
        }
      }
    }
  }

  let discovery: ProjectConfig["discovery"] | null = null;
  if (config.discovery === undefined) {
    // A project.json without `discovery` falls back to the default paths (#119).
    discovery = copyDefault(DEFAULT_DISCOVERY);
  } else if (
    !config.discovery ||
    typeof config.discovery !== "object" ||
    Array.isArray(config.discovery)
  ) {
    addProblem("discovery", "an object", config.discovery);
  } else {
    const discoveryRaw = config.discovery as Record<string, unknown>;
    if (!Array.isArray(discoveryRaw.paths)) {
      addProblem("discovery.paths", "an array", discoveryRaw.paths);
    } else {
      discovery = config.discovery as ProjectConfig["discovery"];
    }
  }

  // A capability is a boolean: `"gateway": "false"` would not match `=== false` and leave Traefik on, so refuse the file.
  if (config.capabilities !== undefined && !isCapabilityMap(config.capabilities)) {
    addProblem("capabilities", "an object of booleans", config.capabilities);
  }

  let tiltignore: ProjectConfig["tiltignore"];
  if (config.tiltignore !== undefined) {
    if (
      !config.tiltignore ||
      typeof config.tiltignore !== "object" ||
      Array.isArray(config.tiltignore)
    ) {
      addProblem("tiltignore", "an object with extra and exclude arrays", config.tiltignore);
    } else {
      const raw = config.tiltignore as Record<string, unknown>;
      const normalized: NonNullable<ProjectConfig["tiltignore"]> = {};
      for (const key of ["extra", "exclude"] as const) {
        const value = raw[key];
        if (value === undefined) continue;
        if (
          !Array.isArray(value) ||
          value.some(
            (line) => typeof line !== "string" || !line.trim() || /[\r\n]/.test(line as string),
          )
        ) {
          addProblem(`tiltignore.${key}`, "an array of single-line strings", value);
        } else {
          normalized[key] = (value as string[]).map((line) => line.trim());
        }
      }
      if (Object.keys(normalized).length > 0) tiltignore = normalized;
    }
  }

  let repos: RepoConfig[] | undefined;
  if (config.repos !== undefined) {
    if (!Array.isArray(config.repos)) {
      addProblem("repos", "an array", config.repos);
    } else {
      repos = [];
      for (const [index, item] of config.repos.entries()) {
        const prefix = `repos[${index}]`;
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          addProblem(prefix, "an object with url and dir", item);
          continue;
        }
        const repo = item as Record<string, unknown>;
        if (typeof repo.url !== "string" || !repo.url.trim()) {
          addProblem(`${prefix}.url`, "a non-empty string", repo.url);
        }
        if (typeof repo.dir !== "string" || !repo.dir.trim()) {
          addProblem(`${prefix}.dir`, "a non-empty string", repo.dir);
        }
        if (repo.branch !== undefined && typeof repo.branch !== "string") {
          addProblem(`${prefix}.branch`, "a string", repo.branch);
        }
        if (
          typeof repo.url === "string" &&
          repo.url.trim() &&
          typeof repo.dir === "string" &&
          repo.dir.trim() &&
          (repo.branch === undefined || typeof repo.branch === "string")
        ) {
          repos.push({
            url: repo.url.trim(),
            dir: repo.dir.trim(),
            ...(typeof repo.branch === "string" && repo.branch.trim()
              ? { branch: repo.branch.trim() }
              : {}),
          });
        }
      }
    }
  }

  if (problems.length > 0) {
    return {
      ok: false,
      problems,
      problem: problems[0],
    };
  }

  const capabilities = config.capabilities as ProjectConfig["capabilities"];

  return {
    ok: true,
    config: {
      version: config.version as string,
      project: config.project as ProjectConfig["project"],
      phases: phases as ProjectConfig["phases"],
      always_enabled_infra: config.always_enabled_infra as string[] | undefined,
      optional_infra: optionalInfra as ProjectConfig["optional_infra"],
      discovery: discovery as ProjectConfig["discovery"],
      overrides: config.overrides as ProjectConfig["overrides"],
      orchestration: config.orchestration as ProjectConfig["orchestration"],
      ...(capabilities ? { capabilities } : {}),
      ...(tiltignore ? { tiltignore } : {}),
      ...(repos ? { repos } : {}),
    },
  };
}

/** The project has no .flisk/project.json yet, as opposed to one that exists but is unreadable or invalid. */
export class ProjectConfigNotFoundError extends NotInProjectError {
  constructor(
    message = "Project config not found. Run 'flisk project --yes' first.",
    suggestions: string[] = ["flisk project --yes"],
    exitCode = 1,
  ) {
    super(message, suggestions, exitCode);
    this.name = "ProjectConfigNotFoundError";
  }
}

/** The project.json path as the user sees it, for messages that name a field of it. */
const PROJECT_JSON_DISPLAY = `.flisk/${PROJECT_JSON}`;

/**
 * Reads, parses, and normalizes `.flisk/project.json` from the given project root.
 *
 * The file is read directly instead of being existence-checked first: `fs.existsSync` swallows
 * filesystem errors and reports an inaccessible config as missing, which hides the real reason.
 * Only a missing file (`ENOENT`) means "not found"; every other read failure keeps its reason.
 *
 * @param projectRoot - Root directory of the Flisk project.
 * @returns The validated and normalized {@link ProjectConfig}.
 */
export function readProjectConfig(projectRoot: string): ProjectConfig {
  const projectJsonPath = path.join(projectRoot, ".flisk", PROJECT_JSON);

  let jsonContent: string;
  try {
    jsonContent = fs.readFileSync(projectJsonPath, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
      throw new ProjectConfigNotFoundError(
        `Project config not found: ${projectJsonPath}. Run 'flisk project --yes' first.`,
        ["flisk project --yes"],
      );
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new ConfigInvalidError(`Could not read project.json at ${projectJsonPath}: ${reason}`, [
      "Check that the file exists and that you can read it",
      "Run `flisk doctor` to check the project",
    ]);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonContent);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ConfigInvalidError(`Could not parse project.json at ${projectJsonPath}: ${reason}`, [
      "Fix the JSON syntax in the file, or restore it from git",
      "Run `flisk project --yes` to create a fresh one",
    ]);
  }

  return validateProjectConfig(parsed, PROJECT_JSON_DISPLAY);
}

/** Normalize a parsed project configuration and identify its source in diagnostics. */
export function validateProjectConfig(
  value: unknown,
  displayPath: string,
  retry = "'flisk config verify'",
): ProjectConfig {
  const normalized = normalizeProjectConfig(value);
  if (!normalized.ok) {
    if (normalized.problems.length === 1) {
      const { field, expected, got } = normalized.problem;
      const name = field ? `${displayPath}.${field}` : displayPath;
      throw new ConfigInvalidError(`${name}: expected ${expected}, got ${describeJsonValue(got)}`, [
        `Fix ${name}, then run ${retry}`,
      ]);
    }

    const lines = normalized.problems.map(({ field, expected, got }) => {
      const name = field ? `${displayPath}.${field}` : displayPath;
      return `  - ${name}: expected ${expected}, got ${describeJsonValue(got)}`;
    });
    const message = `${displayPath} has ${normalized.problems.length} errors:\n${lines.join("\n")}`;
    const suggestions = [`Fix the reported fields in ${displayPath}, then run ${retry}`];
    throw new ConfigInvalidError(message, suggestions);
  }

  return normalized.config;
}

/**
 * True when .flisk/project.json makes the project's own Tiltfile its orchestration source (`flisk import tiltfile`), so
 * `flisk up` runs Tilt with the wrapper. False when there is no readable project.json.
 */
export function isTiltfileOrchestration(projectRoot: string): boolean {
  try {
    return readProjectConfig(projectRoot).orchestration?.source === "tiltfile";
  } catch {
    return false;
  }
}
