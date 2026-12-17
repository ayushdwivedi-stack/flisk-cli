import type { CheckResult, DiscoveredResource } from "../../types/index.js";
/**
 * Flags literal `${VAR}` / `${VAR:-default}` placeholders left in `service.json` or `job.json`
 * after import (#589), so `flisk config verify` and `flisk up` fail instead of silently
 * passing an uninterpolated image or env value to Docker.
 */
export declare function checkUnresolvedPlaceholders(projectRoot?: string, resources?: DiscoveredResource[]): CheckResult;
