import type { DiscoveredResource } from "../types/index.js";
/** `secrets.generate` (#3140): { NAME: "hex:N" | "base64:N" }, N bytes of random data. */
export declare const GENERATE_MIN_BYTES = 8;
export declare const GENERATE_MAX_BYTES = 128;
export interface GenerateSpec {
    format: "hex" | "base64";
    bytes: number;
}
/** Parses "hex:32" / "base64:32"; returns a message when the spec is bad. */
export declare function parseGenerateSpec(spec: unknown): GenerateSpec | string;
export declare function isGenerateName(name: string): boolean;
/** The valid `secrets.generate` entries of a manifest; invalid ones are reported by `secretsErrors`, not here. */
export declare function generateEntries(manifest: Record<string, unknown> | undefined): Map<string, GenerateSpec>;
export declare function generateSecretValue(spec: GenerateSpec): string;
/**
 * Appends every `secrets.generate` name that the env file lacks, once, with a random value. An existing line is never changed
 * or reordered, a new file is created with mode 0600, and a value set in the shell is left alone. Returns the names added (with
 * `dryRun`, the names that would be); the values are never returned, printed or logged.
 */
export declare function ensureGeneratedSecrets(projectRoot: string, resources: DiscoveredResource[], options?: {
    envFilePath?: string;
    env?: NodeJS.ProcessEnv;
    dryRun?: boolean;
}): string[];
/**
 * Tightens a `.env` that was written wider than 0600 to 0600. The importer runs in its own
 * package and writes the `.env` it builds from Compose environment values as 0644 (#120), so
 * `flisk import` tightens the file after a successful run instead. Returns true when the mode
 * was changed; a missing file or one already at 0600 (or tighter) is left alone.
 */
export declare function tightenEnvFileMode(projectRoot: string, envFilePath?: string): boolean;
/**
 * Secures the `.env` before the importer runs (#120): an existing file wider than 0600 is
 * tightened to 0600, and a missing file is created empty at 0600, so the secret values the
 * importer appends are never readable at 0644 — not in the window between the write and the
 * post-run tighten, and not when the import is interrupted. The importer itself writes with
 * `writeFileSync` and no mode, which keeps an existing file's mode, so a pre-secured file stays
 * 0600 whatever the importer does. Returns whether the file was created by this call, so the
 * caller can remove it again when the import wrote nothing to it; null when the directory does
 * not exist (nothing to secure).
 */
export declare function secureEnvFileForImport(projectRoot: string, envFilePath?: string): {
    created: boolean;
} | null;
/**
 * Removes a `.env` that is still empty, so a pre-secured file does not linger when the import
 * wrote no environment values to it. Returns true when a file was removed; a missing file or
 * one with any content is left alone.
 */
export declare function discardEmptyEnvFile(projectRoot: string, envFilePath?: string): boolean;
