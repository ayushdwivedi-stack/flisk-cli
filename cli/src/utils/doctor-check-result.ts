// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// Runtime helpers for doctor check results. They live outside `types/` so that
// `types/diagnostics.ts` stays type-only and the npm package's "main" entry
// (`cli/dist/types/index.js`) does not import a module the tarball does not ship.
import type { CheckResult } from "../types/index.js";

/** Outcome of one doctor check for machine consumers (`flisk doctor --json`). */
export type DoctorCheckStatus = NonNullable<CheckResult["status"]>;

/**
 * Build a skipped check result. `didPass` is `null` so a consumer that filters on
 * `didPass` does not treat an untested check as healthy (#214).
 */
export function skippedCheck(
  name: string,
  message: string,
  extras: Omit<CheckResult, "name" | "didPass" | "message" | "isSkipped" | "status"> = {},
): CheckResult {
  return {
    name,
    didPass: null,
    isSkipped: true,
    status: "skipped",
    message,
    ...extras,
  };
}

/** Derive the machine-facing status for a check result. */
export function doctorCheckStatus(check: CheckResult): DoctorCheckStatus {
  if (check.isSkipped || check.didPass === null) return "skipped";
  if (check.isWarning) return "warn";
  if (check.didPass) return "pass";
  return "fail";
}

/**
 * Normalize a check for JSON output: skipped checks always have `didPass: null` and
 * `status: "skipped"`, even if a probe still set `didPass: true`.
 */
export function normalizeCheckResult(check: CheckResult): CheckResult {
  const status = doctorCheckStatus(check);
  if (status === "skipped") {
    return { ...check, didPass: null, isSkipped: true, status };
  }
  return { ...check, didPass: Boolean(check.didPass), status };
}
