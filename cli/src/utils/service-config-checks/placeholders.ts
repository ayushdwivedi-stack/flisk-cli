// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import type { CheckResult, DiscoveredResource } from "../../types/index.js";
import { isPlainObject } from "../is-plain-object.js";
import { findProjectRoot } from "../paths.js";
import { discoverResourcesFromRoot } from "../services.js";
import { filePath } from "./shared.js";

const UNRESOLVED_VAR_PATTERN = /\$\$|\$\{([A-Za-z_][A-Za-z0-9_]*)(?:[:-][^}]*)?\}/g;
const CHECKED_MANIFEST_KEYS = new Set(["image", "env", "command", "args"]);

function collectPlaceholders(node: unknown, found: Set<string>): void {
  if (typeof node === "string") {
    if (!node.includes("$")) return;
    for (const match of node.matchAll(UNRESOLVED_VAR_PATTERN)) {
      if (match[1]) found.add(match[0]);
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectPlaceholders(item, found);
    return;
  }
  if (isPlainObject(node)) {
    for (const value of Object.values(node)) collectPlaceholders(value, found);
  }
}

/**
 * Flags literal `${VAR}` / `${VAR:-default}` placeholders left in `service.json` or `job.json`
 * after import (#589), so `flisk config verify` and `flisk up` fail instead of silently
 * passing an uninterpolated image or env value to Docker.
 */
export function checkUnresolvedPlaceholders(
  projectRoot = findProjectRoot() ?? process.cwd(),
  resources: DiscoveredResource[] = discoverResourcesFromRoot(projectRoot),
): CheckResult {
  const problems: string[] = [];
  for (const resource of resources) {
    const found = new Set<string>();
    if (isPlainObject(resource.config)) {
      for (const [key, value] of Object.entries(resource.config)) {
        if (CHECKED_MANIFEST_KEYS.has(key)) collectPlaceholders(value, found);
      }
    }
    if (found.size > 0) {
      problems.push(`${filePath(projectRoot, resource)}: unresolved ${[...found].join(", ")}`);
    }
  }
  if (problems.length === 0) {
    return {
      name: "Unresolved Placeholders",
      didPass: true,
      message: "No unresolved ${VAR} placeholders in service manifests",
    };
  }
  return {
    name: "Unresolved Placeholders",
    didPass: false,
    message: `Unresolved environment placeholder(s) in manifest:\n    ${problems.join("\n    ")}`,
    fix: "Set the missing variable(s) in .env or replace the ${VAR} placeholder in service.json",
  };
}
