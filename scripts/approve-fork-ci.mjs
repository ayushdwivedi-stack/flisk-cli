// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// Maintainer helper for approving pending `action_required` GitHub Actions runs on a fork PR (#467).
//
// Usage:
//   node scripts/approve-fork-ci.mjs <pr-number> [--repo flisk-sh/flisk-cli] [--max-queued 10] [--dry-run] [--json]
//
// Safety gates enforced before approving any run:
//   1. Refuses and names every matching file when the PR changes a sensitive path:
//      `.github/**`, `scripts/**`, package manifests, or lockfiles.
//   2. Refuses when queued workflow runs across the repository exceed `--max-queued` (default: 10).
//   3. Approves every `action_required` workflow run for the PR's current head SHA (remember: GitHub
//      requires re-approval per head commit and per workflow).
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_REPO = "flisk-sh/flisk-cli";
export const DEFAULT_MAX_QUEUED = 10;

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const PR_NUMBER_PATTERN = /^[1-9]\d*$/;

const SENSITIVE_RULES = [
	{
		category: "github-config",
		reason: "changes under .github/ (workflows, actions, or repo automation)",
		test: (file) => file === ".github" || file.startsWith(".github/"),
	},
	{
		category: "scripts",
		reason: "changes under scripts/ (repo automation and CI helpers)",
		test: (file) => file === "scripts" || file.startsWith("scripts/"),
	},
	{
		category: "manifest",
		reason: "changes a package manifest",
		test: (file) =>
			/(?:^|\/)(?:package\.json|pyproject\.toml|Cargo\.toml|go\.mod|requirements[^/]*\.txt)$/.test(
				file,
			),
	},
	{
		category: "lockfile",
		reason: "changes a dependency lockfile",
		test: (file) =>
			/(?:^|\/)(?:bun\.lockb?|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|go\.sum|uv\.lock|poetry\.lock)$/.test(
				file,
			),
	},
];

/** Normalizes a repo-relative path to POSIX slashes without a leading `./`. */
function normalizePath(filePath) {
	return String(filePath).replaceAll("\\", "/").replace(/^\.\//, "");
}

/**
 * Returns every changed path that triggers a sensitive-path hold, with the rule category and reason.
 */
export function findSensitivePaths(files) {
	const matches = [];
	for (const raw of files) {
		const file = normalizePath(raw);
		for (const rule of SENSITIVE_RULES) {
			if (rule.test(file)) {
				matches.push({ path: file, category: rule.category, reason: rule.reason });
				break;
			}
		}
	}
	return matches;
}

/** Parses CLI arguments into `{ ok, options, error }`. */
export function parseArgs(argv) {
	const options = {
		prNumber: null,
		repo: process.env.GITHUB_REPOSITORY ?? DEFAULT_REPO,
		maxQueued: DEFAULT_MAX_QUEUED,
		dryRun: false,
		json: false,
	};

	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === "--dry-run") {
			options.dryRun = true;
		} else if (arg === "--json") {
			options.json = true;
		} else if (arg === "--repo") {
			const value = argv[++i];
			if (!value || !REPO_PATTERN.test(value)) {
				return { ok: false, error: `Invalid --repo value "${value ?? ""}"; expected <owner>/<repo>.` };
			}
			options.repo = value;
		} else if (arg === "--max-queued") {
			const raw = argv[++i];
			const parsed = Number(raw);
			if (!raw || !Number.isInteger(parsed) || parsed < 0) {
				return { ok: false, error: `Invalid --max-queued value "${raw ?? ""}"; expected a non-negative integer.` };
			}
			options.maxQueued = parsed;
		} else if (arg === "-h" || arg === "--help") {
			return { ok: false, help: true, error: null };
		} else if (arg.startsWith("-")) {
			return { ok: false, error: `Unknown option: ${arg}` };
		} else if (options.prNumber === null) {
			if (!PR_NUMBER_PATTERN.test(arg)) {
				return { ok: false, error: `Invalid PR number "${arg}"; expected a positive integer.` };
			}
			options.prNumber = Number(arg);
		} else {
			return { ok: false, error: `Unexpected extra argument: ${arg}` };
		}
	}

	if (options.prNumber === null) {
		return { ok: false, error: "Missing required <pr-number> argument." };
	}
	if (!REPO_PATTERN.test(options.repo)) {
		return { ok: false, error: `Invalid repository "${options.repo}"; expected <owner>/<repo>.` };
	}
	return { ok: true, options };
}

function defaultRunGh(args) {
	return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }); // NOSONAR
}

/**
 * Inspects a PR and approves all `action_required` runs for its current head SHA when safe.
 * Pure orchestration with an injectable `runGh` callback for unit tests.
 */
export function approveForkCi({
	prNumber,
	repo = DEFAULT_REPO,
	maxQueued = DEFAULT_MAX_QUEUED,
	dryRun = false,
	runGh = defaultRunGh,
}) {
	const pr = JSON.parse(runGh(["api", `repos/${repo}/pulls/${prNumber}`]));
	const headSha = pr?.head?.sha;
	if (typeof headSha !== "string" || !headSha) {
		throw new Error(`Could not determine head SHA for PR #${prNumber}.`);
	}

	const rawFiles = JSON.parse(
		runGh([
			"api",
			"--paginate",
			"--slurp",
			`repos/${repo}/pulls/${prNumber}/files?per_page=100`,
		]),
	);
	const files = rawFiles.flat().map((entry) => entry.filename).filter(Boolean);
	const sensitive = findSensitivePaths(files);
	if (sensitive.length > 0) {
		return {
			ok: false,
			reason: "sensitive-paths",
			prNumber,
			headSha,
			sensitivePaths: sensitive,
			approved: [],
			message: `Refusing to approve PR #${prNumber}: touches ${sensitive.length} sensitive path(s). Inspect the diff manually before approving.`,
		};
	}

	const queuedPayload = JSON.parse(
		runGh(["api", `repos/${repo}/actions/runs?status=queued&per_page=1`]),
	);
	const queuedCount = Number(queuedPayload?.total_count ?? 0);
	if (queuedCount > maxQueued) {
		return {
			ok: false,
			reason: "throttle",
			prNumber,
			headSha,
			queuedCount,
			maxQueued,
			approved: [],
			message: `Refusing to approve PR #${prNumber}: ${queuedCount} workflow runs are currently queued (throttle limit: ${maxQueued}). Wait for the runner queue to drain and retry.`,
		};
	}

	const runsPayload = JSON.parse(
		runGh([
			"api",
			`repos/${repo}/actions/runs?status=action_required&head_sha=${headSha}&per_page=100`,
		]),
	);
	const pendingRuns = Array.isArray(runsPayload?.workflow_runs) ? runsPayload.workflow_runs : [];

	const approved = [];
	for (const run of pendingRuns) {
		if (!dryRun) {
			runGh(["api", "--method", "POST", `repos/${repo}/actions/runs/${run.id}/approve`]);
		}
		approved.push({
			id: run.id,
			name: run.name ?? `run-${run.id}`,
			url: run.html_url ?? null,
		});
	}

	return {
		ok: true,
		dryRun,
		prNumber,
		headSha,
		queuedCount,
		maxQueued,
		approved,
		message:
			approved.length === 0
				? `No action_required workflow runs found for PR #${prNumber} at ${headSha.slice(0, 7)}.`
				: `${dryRun ? "Would approve" : "Approved"} ${approved.length} workflow run(s) for PR #${prNumber} at ${headSha.slice(0, 7)}.`,
	};
}

function usage() {
	return [
		"Usage: node scripts/approve-fork-ci.mjs <pr-number> [options]",
		"",
		"Options:",
		`  --repo <owner/repo>   Target repository (default: ${DEFAULT_REPO})`,
		`  --max-queued <n>      Refuse approval when queued runs exceed n (default: ${DEFAULT_MAX_QUEUED})`,
		"  --dry-run             Run all safety checks and list pending runs without approving",
		"  --json                Print one JSON result object to stdout",
		"  -h, --help            Show this help",
	].join("\n");
}

function main(argv) {
	const parsed = parseArgs(argv);
	if (!parsed.ok) {
		if (parsed.help) {
			console.log(usage());
			return 0;
		}
		console.error(`approve-fork-ci: ${parsed.error}`);
		console.error(usage());
		return 2;
	}

	const { options } = parsed;
	let result;
	try {
		result = approveForkCi(options);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (options.json) {
			console.log(JSON.stringify({ ok: false, reason: "error", message }));
		} else {
			console.error(`approve-fork-ci: ${message}`);
		}
		return 1;
	}

	if (options.json) {
		console.log(JSON.stringify(result));
		return result.ok ? 0 : 1;
	}

	if (!result.ok) {
		console.error(`Hold: ${result.message}`);
		if (result.reason === "sensitive-paths") {
			for (const entry of result.sensitivePaths) {
				console.error(`  - ${entry.path} (${entry.reason})`);
			}
		}
		return 1;
	}

	console.log(result.message);
	for (const run of result.approved) {
		console.log(`  - ${run.name} (id ${run.id})${run.url ? ` ${run.url}` : ""}`);
	}
	return 0;
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	process.exitCode = main(process.argv.slice(2));
}
