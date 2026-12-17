import type { ImportPlannedWrite } from "./plan.js";
import type { CoverageFinding } from "./summary.js";
export type ReadImportFile = (path: string) => string | null;
export interface PlannedServiceEnvWrite {
    name: string;
    write?: {
        path: string;
        action?: ImportPlannedWrite["action"];
    };
}
export interface UnresolvedImportEnv {
    service: string;
    path: string;
    variables: string[];
}
export interface SyncEnvPlaceholdersResult {
    repaired: string[];
    unresolved: UnresolvedImportEnv[];
}
/** Parses a `.env` file into key-value pairs, matching Compose's basic `.env` rules. */
export declare function parseDotEnv(content: string): Record<string, string>;
/** Loads `.env` from `dir` (if present) and merges `processEnv` on top, matching Compose precedence. */
export declare function loadImportEnv(dir: string, options?: {
    readFile?: ReadImportFile;
    processEnv?: NodeJS.ProcessEnv;
}): Record<string, string | undefined>;
/**
 * Interpolates `${VAR}`, `${VAR:-default}`, and `${VAR-default}` in `input` using `env`.
 * Escaped `$$` is preserved as `$`. Any variable missing from `env` without a default stays
 * as its literal `${VAR}` placeholder and is recorded in `unresolved`.
 */
export declare function interpolateComposeVars(input: string, env: Record<string, string | undefined>): {
    value: string;
    unresolved: string[];
};
/** Recursively resolves `${VAR}` placeholders in a parsed `service.json` manifest. */
export declare function resolveManifestPlaceholders(manifest: unknown, env: Record<string, string | undefined>): {
    resolved: unknown;
    unresolved: string[];
    changed: boolean;
};
/**
 * Resolves `${VAR}` and `${VAR:-default}` placeholders in imported `service.json` files using
 * `.env` in `dir` and the current environment (#589). Files kept as-is (`exists-kept`) are
 * left untouched.
 */
export declare function syncImportedEnvPlaceholders(services: PlannedServiceEnvWrite[], dir: string, options?: {
    readFile?: ReadImportFile;
    writeFile?: (path: string, content: string) => void;
    processEnv?: NodeJS.ProcessEnv;
}): SyncEnvPlaceholdersResult;
/**
 * Returns coverage findings for any `${VAR}` placeholders that remain unresolved in written
 * `service.json` files after `.env` and environment interpolation.
 */
export declare function unresolvedEnvPlaceholderFindings(unresolved: UnresolvedImportEnv[]): CoverageFinding[];
