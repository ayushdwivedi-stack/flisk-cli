import type { CheckResult } from "../types/index.js";
/** Outcome of one doctor check for machine consumers (`flisk doctor --json`). */
export type DoctorCheckStatus = NonNullable<CheckResult["status"]>;
/**
 * Build a skipped check result. `didPass` is `null` so a consumer that filters on
 * `didPass` does not treat an untested check as healthy (#214).
 */
export declare function skippedCheck(name: string, message: string, extras?: Omit<CheckResult, "name" | "didPass" | "message" | "isSkipped" | "status">): CheckResult;
/** Derive the machine-facing status for a check result. */
export declare function doctorCheckStatus(check: CheckResult): DoctorCheckStatus;
/**
 * Normalize a check for JSON output: skipped checks always have `didPass: null` and
 * `status: "skipped"`, even if a probe still set `didPass: true`.
 */
export declare function normalizeCheckResult(check: CheckResult): CheckResult;
