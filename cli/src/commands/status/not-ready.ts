// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import type { DiscoveredResource, ServiceRuntimeState } from "../../types/index.js";
import { formatCount } from "../../utils/formatting.js";
import { strictNotReady } from "../../utils/service-readiness.js";

export { strictNotReady };

/**
 * `strictNotReady` for the services a run launches. When locally disabled services leave nothing to launch although the
 * project has services, nothing is running, so `--strict` still fails (null) instead of passing on an empty list. A
 * service the runtime reports as `stopped` is known not running, so it fails the gate like a failing one and is named
 * alongside it (#601): `strictNotReady` alone only names failing or still-starting services, which is what `wait`
 * needs for its own stopped handling, so the stopped merge lives here in the `status` wrapper.
 */
export function strictNotReadyForRun(
  launched: readonly Pick<DiscoveredResource, "name" | "type" | "config">[],
  states: Record<string, ServiceRuntimeState> | null,
  discoveredCount: number,
): string[] | null {
  if (launched.length === 0 && discoveredCount > 0 && states !== null) return null;
  const notReady = strictNotReady(launched, states);
  if (notReady === null) return null;
  const blocked = new Set(notReady);
  for (const resource of launched) {
    if (states?.[resource.name]?.status === "stopped") blocked.add(resource.name);
  }
  return launched.map((resource) => resource.name).filter((name) => blocked.has(name));
}

/** `--strict` turns the answer into the exit code (#3826): output is unchanged, one line on stderr says why it is 1. */
export function failStrictStatus(notReady: string[] | null): void {
  if (notReady === null) {
    console.error("flisk status --strict: nothing is running. Start it with: flisk up");
    process.exitCode = 1;
  } else if (notReady.length > 0) {
    console.error(
      `flisk status --strict: ${formatCount(notReady.length, "service")} not ready: ${notReady.join(", ")}`,
    );
    process.exitCode = 1;
  }
}
