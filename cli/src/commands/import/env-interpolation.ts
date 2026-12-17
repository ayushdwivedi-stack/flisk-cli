// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isPlainObject } from "../../utils/is-plain-object.js";
import type { ImportPlannedWrite } from "./plan.js";
import type { CoverageFinding } from "./summary.js";

export type ReadImportFile = (path: string) => string | null;

const defaultReadFile: ReadImportFile = (path) =>
  existsSync(path) ? readFileSync(path, "utf-8") : null;

export interface PlannedServiceEnvWrite {
  name: string;
  write?: { path: string; action?: ImportPlannedWrite["action"] };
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

// Matches `$$` (escaped dollar in Compose) or `${VAR}`, `${VAR:-default}`, `${VAR-default}`.
const COMPOSE_VAR_PATTERN = /\$\$|\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:-|-)([^}]*))?\}/g;

/** Parses a `.env` file into key-value pairs, matching Compose's basic `.env` rules. */
export function parseDotEnv(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const withoutExport = trimmed.startsWith("export ") ? trimmed.slice(7).trimStart() : trimmed;
    const eq = withoutExport.indexOf("=");
    if (eq <= 0) continue;
    const key = withoutExport.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = withoutExport.slice(eq + 1).trim();
    if (value.startsWith('"') || value.startsWith("'")) {
      const quote = value[0];
      const close = value.indexOf(quote, 1);
      if (close >= 0) value = value.slice(1, close);
    } else {
      const comment = value.search(/\s#/);
      if (comment >= 0) value = value.slice(0, comment).trimEnd();
    }
    result[key] = value;
  }
  return result;
}

/** Loads `.env` from `dir` (if present) and merges `processEnv` on top, matching Compose precedence. */
export function loadImportEnv(
  dir: string,
  options: { readFile?: ReadImportFile; processEnv?: NodeJS.ProcessEnv } = {},
): Record<string, string | undefined> {
  const readFile = options.readFile ?? defaultReadFile;
  const dotEnvPath = join(dir, ".env");
  const dotEnvContent = readFile(dotEnvPath);
  const fromDotEnv = dotEnvContent ? parseDotEnv(dotEnvContent) : {};
  const processEnv = options.processEnv ?? process.env;
  return { ...fromDotEnv, ...processEnv };
}

/**
 * Interpolates `${VAR}`, `${VAR:-default}`, and `${VAR-default}` in `input` using `env`.
 * Escaped `$$` is preserved as `$`. Any variable missing from `env` without a default stays
 * as its literal `${VAR}` placeholder and is recorded in `unresolved`.
 */
export function interpolateComposeVars(
  input: string,
  env: Record<string, string | undefined>,
): { value: string; unresolved: string[] } {
  const unresolved: string[] = [];
  const seen = new Set<string>();
  const value = input.replace(
    COMPOSE_VAR_PATTERN,
    (match, name: string | undefined, op: string | undefined, fallback: string | undefined) => {
      if (!name) return "$";
      const envVal = env[name];
      if (op === ":-") {
        if (envVal !== undefined && envVal !== "") return envVal;
        return fallback ?? "";
      }
      if (op === "-") {
        if (envVal !== undefined) return envVal;
        return fallback ?? "";
      }
      if (envVal !== undefined) return envVal;
      if (!seen.has(name)) {
        seen.add(name);
        unresolved.push(name);
      }
      return match;
    },
  );
  return { value, unresolved };
}

const INTERPOLATED_MANIFEST_KEYS = new Set(["image", "env", "command", "args"]);

/** Recursively resolves `${VAR}` placeholders in a parsed `service.json` manifest. */
export function resolveManifestPlaceholders(
  manifest: unknown,
  env: Record<string, string | undefined>,
): { resolved: unknown; unresolved: string[]; changed: boolean } {
  const unresolved: string[] = [];
  const seen = new Set<string>();
  let changed = false;

  const visit = (node: unknown): unknown => {
    if (typeof node === "string") {
      if (!node.includes("$")) return node;
      const res = interpolateComposeVars(node, env);
      for (const name of res.unresolved) {
        if (!seen.has(name)) {
          seen.add(name);
          unresolved.push(name);
        }
      }
      if (res.value !== node) changed = true;
      return res.value;
    }
    if (Array.isArray(node)) {
      return node.map(visit);
    }
    if (isPlainObject(node)) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node)) {
        out[k] = visit(v);
      }
      return out;
    }
    return node;
  };

  if (!isPlainObject(manifest)) {
    return { resolved: manifest, unresolved, changed };
  }
  const resolved: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(manifest)) {
    resolved[k] = INTERPOLATED_MANIFEST_KEYS.has(k) ? visit(v) : v;
  }
  return { resolved, unresolved, changed };
}

/**
 * Resolves `${VAR}` and `${VAR:-default}` placeholders in imported `service.json` files using
 * `.env` in `dir` and the current environment (#589). Files kept as-is (`exists-kept`) are
 * left untouched.
 */
export function syncImportedEnvPlaceholders(
  services: PlannedServiceEnvWrite[],
  dir: string,
  options: {
    readFile?: ReadImportFile;
    writeFile?: (path: string, content: string) => void;
    processEnv?: NodeJS.ProcessEnv;
  } = {},
): SyncEnvPlaceholdersResult {
  const readFile = options.readFile ?? defaultReadFile;
  const writeFile = options.writeFile ?? ((path, content) => writeFileSync(path, content, "utf-8"));
  const env = loadImportEnv(dir, { readFile, processEnv: options.processEnv });
  const repaired: string[] = [];
  const unresolved: UnresolvedImportEnv[] = [];

  for (const planned of services) {
    const writePath = planned.write?.path;
    if (!writePath || planned.write?.action === "exists-kept") continue;
    try {
      const content = readFile(writePath);
      if (!content) continue;
      const manifest: unknown = JSON.parse(content);
      if (!isPlainObject(manifest)) continue;
      const result = resolveManifestPlaceholders(manifest, env);
      if (result.unresolved.length > 0) {
        unresolved.push({
          service: planned.name,
          path: writePath,
          variables: result.unresolved,
        });
      }
      if (!result.changed) continue;
      writeFile(writePath, `${JSON.stringify(result.resolved, null, 2)}\n`);
      repaired.push(writePath);
    } catch {
      // Best-effort post-processing; ignore unreadable or invalid JSON files.
    }
  }

  return { repaired, unresolved };
}

/**
 * Returns coverage findings for any `${VAR}` placeholders that remain unresolved in written
 * `service.json` files after `.env` and environment interpolation.
 */
export function unresolvedEnvPlaceholderFindings(
  unresolved: UnresolvedImportEnv[],
): CoverageFinding[] {
  return unresolved.map((entry) => ({
    label: `${entry.service}: unresolved placeholder(s) ${entry.variables.map((v) => `\${${v}}`).join(", ")} (not set in .env or environment)`,
    anchor: "cov-env-interpolation",
  }));
}
