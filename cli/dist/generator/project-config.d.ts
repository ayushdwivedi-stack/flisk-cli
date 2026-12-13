import type { ProjectConfig } from "../types/index.js";
import { NotInProjectError } from "../utils/errors.js";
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
export type ProjectConfigProblem = {
    field: string;
    expected: string;
    got: unknown;
};
export type NormalizedProjectConfig = {
    ok: true;
    config: ProjectConfig;
} | {
    ok: false;
    problems: ProjectConfigProblem[];
    problem: ProjectConfigProblem;
};
/**
 * The phase table a project.json without `phases` (or legacy `stacks`) falls back to (#119). It is
 * the same table `flisk project --yes` writes: the core stacks enabled by default. A local-runtime
 * project.json omits the table because its phases enable stacks that cannot run locally; the
 * fallback keeps every reader working on the trimmed file, and nothing changes at runtime.
 */
export declare const DEFAULT_PHASES: ProjectConfig["phases"];
/**
 * The infra flags a project.json without `optional_infra` falls back to (#119): everything off
 * except `golden_image`, which is the default for a project with no Docker.
 */
export declare const DEFAULT_OPTIONAL_INFRA: ProjectConfig["optional_infra"];
/** The discovery block a project.json without `discovery` falls back to (#119). */
export declare const DEFAULT_DISCOVERY: ProjectConfig["discovery"];
/** A deep copy of a default block, so a caller mutating the normalized config never mutates the shared default. */
export declare function copyDefault<T>(value: T): T;
export declare function normalizeProjectConfig(value: unknown): NormalizedProjectConfig;
/** The project has no .flisk/project.json yet, as opposed to one that exists but is unreadable or invalid. */
export declare class ProjectConfigNotFoundError extends NotInProjectError {
    constructor(message?: string, suggestions?: string[], exitCode?: number);
}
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
export declare function readProjectConfig(projectRoot: string): ProjectConfig;
/** Normalize a parsed project configuration and identify its source in diagnostics. */
export declare function validateProjectConfig(value: unknown, displayPath: string, retry?: string): ProjectConfig;
/**
 * True when .flisk/project.json makes the project's own Tiltfile its orchestration source (`flisk import tiltfile`), so
 * `flisk up` runs Tilt with the wrapper. False when there is no readable project.json.
 */
export declare function isTiltfileOrchestration(projectRoot: string): boolean;
