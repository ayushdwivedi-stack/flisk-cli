import type { DiscoveredResource, ServiceRuntimeState } from "../../types/index.js";
import { strictNotReady } from "../../utils/service-readiness.js";
export { strictNotReady };
/**
 * `strictNotReady` for the services a run launches. When locally disabled services leave nothing to launch although the
 * project has services, nothing is running, so `--strict` still fails (null) instead of passing on an empty list. A
 * service the runtime reports as `stopped` is known not running, so it fails the gate like a failing one and is named
 * alongside it (#601): `strictNotReady` alone only names failing or still-starting services, which is what `wait`
 * needs for its own stopped handling, so the stopped merge lives here in the `status` wrapper.
 */
export declare function strictNotReadyForRun(launched: readonly Pick<DiscoveredResource, "name" | "type" | "config">[], states: Record<string, ServiceRuntimeState> | null, discoveredCount: number): string[] | null;
/** `--strict` turns the answer into the exit code (#3826): output is unchanged, one line on stderr says why it is 1. */
export declare function failStrictStatus(notReady: string[] | null): void;
