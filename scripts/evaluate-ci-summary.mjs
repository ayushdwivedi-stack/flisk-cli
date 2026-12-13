// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// Evaluates the `needs` map for `.github/workflows/ci.yml`'s aggregate `📋 Summary` gate (#467).
// Prevents false greens when `changes` fails/cancels (which causes every downstream job to be
// reported as `skipped`) or when `test` and other code checks are skipped on a non-docs-only PR.
//
// Usage:
//   NEEDS='...' node scripts/evaluate-ci-summary.mjs
// Writes the Markdown CI Summary table to `$GITHUB_STEP_SUMMARY` (when set) and stdout.
import { appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Jobs that must always succeed on every CI run (including docs-only PRs and merge_group). */
export const ALWAYS_REQUIRED_JOBS = ["changes", "quick-checks"];

/** Jobs that must succeed whenever `changes.outputs.docs_only !== "true"`. */
export const CODE_REQUIRED_JOBS = ["lint", "repo-scripts", "test", "package", "package-smoke"];

function statusLabel(result) {
	if (result === "success") return "✅ Passed";
	if (result === "skipped") return "⏭️ Skipped";
	if (result === "cancelled") return "🚫 Cancelled";
	return "❌ Failed";
}

/**
 * Evaluates a GitHub Actions `needs` JSON object and returns:
 * - `ok`: true only when every required job ran and succeeded and no job failed or was cancelled.
 * - `reasons`: human-readable failure reasons (empty when `ok` is true).
 * - `markdown`: the CI Summary table for `$GITHUB_STEP_SUMMARY`.
 */
export function evaluateCiSummary(needs) {
	if (!needs || typeof needs !== "object" || Array.isArray(needs)) {
		return {
			ok: false,
			reasons: ["Invalid NEEDS payload: expected a JSON object of job results."],
			markdown: "## CI Summary\n\nInvalid NEEDS payload.\n",
		};
	}

	const entries = Object.entries(needs);
	const rows = entries.map(([name, info]) => `| ${name} | ${statusLabel(info?.result)} |`);
	const markdown = ["## CI Summary", "", "| Check | Result |", "|---|---|", ...rows, ""].join("\n");

	const reasons = [];
	const docsOnly = String(needs.changes?.outputs?.docs_only ?? "").toLowerCase() === "true";

	for (const job of ALWAYS_REQUIRED_JOBS) {
		const result = needs[job]?.result;
		if (result !== "success") {
			reasons.push(`Required job "${job}" did not succeed (result: ${result ?? "missing"}).`);
		}
	}

	if (!docsOnly) {
		for (const job of CODE_REQUIRED_JOBS) {
			const result = needs[job]?.result;
			if (result !== "success") {
				reasons.push(
					`Required code check "${job}" did not run and succeed on a non-docs-only change (result: ${result ?? "missing"}).`,
				);
			}
		}
	}

	const alreadyReported = new Set([
		...ALWAYS_REQUIRED_JOBS,
		...(docsOnly ? [] : CODE_REQUIRED_JOBS),
	]);
	for (const [name, info] of entries) {
		const result = info?.result;
		if (alreadyReported.has(name)) continue;
		if (result !== "success" && result !== "skipped") {
			reasons.push(`Job "${name}" did not pass (result: ${result ?? "missing"}).`);
		}
	}

	return {
		ok: reasons.length === 0,
		reasons,
		markdown,
	};
}

function main() {
	const raw = process.env.NEEDS;
	if (!raw) {
		console.error("::error::NEEDS environment variable is not set.");
		return 1;
	}
	let parsed;
	try {
		parsed = JSON.parse(raw);
	} catch (error) {
		console.error(
			`::error::Could not parse NEEDS JSON: ${error instanceof Error ? error.message : String(error)}`,
		);
		return 1;
	}

	const { ok, reasons, markdown } = evaluateCiSummary(parsed);
	const summaryFile = process.env.GITHUB_STEP_SUMMARY;
	if (summaryFile) {
		appendFileSync(summaryFile, markdown, "utf8");
	}
	process.stdout.write(markdown);

	if (!ok) {
		for (const reason of reasons) {
			console.error(`::error::${reason}`);
		}
		return 1;
	}
	return 0;
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	process.exitCode = main();
}
