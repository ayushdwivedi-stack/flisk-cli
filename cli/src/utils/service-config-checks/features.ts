// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import type { CheckResult, DiscoveredResource } from "../../types/index.js";
import { formatCount } from "../formatting.js";
import { findProjectRoot } from "../paths.js";
import { RESOURCE_COMMAND_FEATURES } from "../resource-features.js";
import { VALID_RESOURCE_FEATURES } from "../service-manifest-rules.js";
import { discoverResourcesFromRoot } from "../services.js";
import { filePath } from "./shared.js";

// The discovery whitelist plus what `flisk resource --feature` writes (drizzle is not in the discovery list).
const KNOWN_FEATURES: readonly string[] = [
  ...new Set<string>([...VALID_RESOURCE_FEATURES, ...RESOURCE_COMMAND_FEATURES]),
];
const KNOWN_FEATURE_SET: ReadonlySet<string> = new Set(KNOWN_FEATURES);

/**
 * A `featuresEnabled` entry the CLI does not know generates nothing, so a typo (or a value written by an older CLI)
 * would sit in service.json unnoticed. `flisk resource --feature` rejects such names up front (#319); this is the same
 * rule for a manifest that already holds one, so `flisk config verify` fails on it instead of reporting "in sync" (#602).
 */
export function checkUnknownFeatures(
  projectRoot = findProjectRoot() ?? process.cwd(),
  resources: DiscoveredResource[] = discoverResourcesFromRoot(projectRoot),
): CheckResult {
  const lines: string[] = [];
  for (const resource of resources) {
    const features: unknown = resource.config?.featuresEnabled;
    if (!Array.isArray(features)) continue;
    for (const feature of features) {
      if (typeof feature === "string" && KNOWN_FEATURE_SET.has(feature)) continue;
      lines.push(
        `${filePath(projectRoot, resource)} featuresEnabled ${JSON.stringify(feature)}: not a known feature`,
      );
    }
  }
  if (lines.length === 0) {
    return {
      name: "Unknown featuresEnabled",
      didPass: true,
      message: "Every featuresEnabled entry is a known feature",
    };
  }
  return {
    name: "Unknown featuresEnabled",
    didPass: false,
    message: `${formatCount(lines.length, "unknown feature")}:\n    ${lines.join("\n    ")}`,
    fix: `Remove the entry, or change it to one of: ${KNOWN_FEATURES.join(", ")}`,
  };
}
