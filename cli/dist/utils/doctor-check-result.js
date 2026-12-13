/**
 * Build a skipped check result. `didPass` is `null` so a consumer that filters on
 * `didPass` does not treat an untested check as healthy (#214).
 */
export function skippedCheck(name, message, extras = {}) {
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
export function doctorCheckStatus(check) {
    if (check.isSkipped || check.didPass === null)
        return "skipped";
    if (check.isWarning)
        return "warn";
    if (check.didPass)
        return "pass";
    return "fail";
}
/**
 * Normalize a check for JSON output: skipped checks always have `didPass: null` and
 * `status: "skipped"`, even if a probe still set `didPass: true`.
 */
export function normalizeCheckResult(check) {
    const status = doctorCheckStatus(check);
    if (status === "skipped") {
        return { ...check, didPass: null, isSkipped: true, status };
    }
    return { ...check, didPass: Boolean(check.didPass), status };
}
