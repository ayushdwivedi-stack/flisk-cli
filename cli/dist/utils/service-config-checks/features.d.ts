import type { CheckResult, DiscoveredResource } from "../../types/index.js";
/**
 * A `featuresEnabled` entry the CLI does not know generates nothing, so a typo (or a value written by an older CLI)
 * would sit in service.json unnoticed. `flisk resource --feature` rejects such names up front (#319); this is the same
 * rule for a manifest that already holds one, so `flisk config verify` fails on it instead of reporting "in sync" (#602).
 */
export declare function checkUnknownFeatures(projectRoot?: string, resources?: DiscoveredResource[]): CheckResult;
