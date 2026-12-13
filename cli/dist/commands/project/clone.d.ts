import type { DiscoveredResource, ProjectConfig } from "../../types/index.js";
/**
 * Stack names discovered from service.json files already in the repo (e.g. a
 * cloned starter template). Tilt's discovery groups app resources by this
 * same `stack` field, so a stack must appear here to ever be enabled by
 * `should_enable()` - without it, `flisk up` would launch infra only and no
 * app services would come up, however many the repo actually has.
 */
export declare function discoverExistingServiceStacks(projectRoot: string, resources?: DiscoveredResource[]): string[];
export declare function syncDiscoveredStacksToPreAlpha(projectConfig: ProjectConfig, discoveredStacks: string[]): string[];
/**
 * Adds stacks that have service.json files but aren't in any phase to
 * pre_alpha, so a resource scaffolded after `flisk project` is picked up by
 * `flisk up` without re-running `flisk project`. Returns the stacks it enabled.
 */
export declare function enableDiscoveredStacks(projectRoot: string, resources?: DiscoveredResource[]): string[];
/** The last non-empty line of a child process error, for a one-line failure message. */
export declare function lastLine(text: string): string;
/** Clones (or copies) a starter template and resolves to the absolute directory it landed in. */
export declare function cloneProjectTemplate(templateName: string, targetDir: string | undefined, runtimeNextSteps: string[], options?: {
    quiet?: boolean;
}): Promise<string>;
export declare const DEFAULT_PROJECT_JSON: ProjectConfig;
/**
 * The shape `.flisk/project.json` takes for a local-runtime project (#119): only the blocks the
 * local runtime reads - `version`, `project` (name/version) and `discovery` (paths). The phase
 * table, `enabledStacks` and `optional_infra` flags describe Docker/Tilt infrastructure a local
 * project cannot use, so they are omitted; readers fall back to the current defaults for the
 * missing blocks (`normalizeProjectConfig` in `generator/project-config.ts`).
 */
export declare const LOCAL_DEFAULT_PROJECT_JSON: {
    version: string;
    project: {
        name: string;
        version: string;
    };
    discovery: {
        paths: string[];
    };
};
/**
 * True when a project root should get the trimmed local-runtime project.json (#119): every
 * service runs as a local process and no service declares a stack (a stack would need the phase
 * table to record it). Vacuously true for an empty folder. A missing or unreadable folder has no
 * services, so it counts as local. The internal discovery is discarded afterwards
 * (`clearDiscoveryCache`) so later discovery in the same process re-walks the folder instead of
 * reusing this snapshot.
 */
export declare function isLocalRuntimeProject(projectRoot: string): boolean;
/**
 * Whether a raw parsed project.json already carries Docker content (#119): any non-empty
 * `enabledStacks`/`services` list, or any `optional_infra` flag set to true. A `--force --yes`
 * reset of such a file must rewrite the full shape, not trim it away.
 */
export declare function rawConfigHasDockerContent(raw: unknown): boolean;
/**
 * Writes .flisk/project.json with the defaults `flisk project --yes` uses, and nothing else: no generated Tiltfile, Compose file,
 * .env or engine copy. `flisk up` uses it to adopt a directory of `command` services as a project, so `flisk down` and
 * `flisk doctor` find it afterwards. A local-runtime project (every service a local process, or no services at all)
 * gets the trimmed shape; anything needing Docker/Tilt gets the full file. Returns the config that was written.
 */
export declare function writeDefaultProjectConfig(projectRoot: string, options?: {
    name?: string;
}): ProjectConfig;
