// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	approveForkCi,
	DEFAULT_MAX_QUEUED,
	findSensitivePaths,
	parseArgs,
} from "./approve-fork-ci.mjs";

function mockGh({
	headSha = "abc1234deadbeef",
	files = ["cli/src/commands/open.ts"],
	queued = 2,
	runs = [
		{ id: 101, name: "🔀 PR | CI | Checks", html_url: "https://example.test/runs/101" },
		{ id: 102, name: "GEL", html_url: "https://example.test/runs/102" },
	],
} = {}) {
	const calls = [];
	const runGh = (args) => {
		calls.push(args);
		const joined = args.join(" ");
		if (joined.includes("/pulls/451/files")) {
			return JSON.stringify([files.map((filename) => ({ filename }))]);
		}
		if (joined.includes("/pulls/451")) {
			return JSON.stringify({ head: { sha: headSha } });
		}
		if (joined.includes("status=queued")) {
			return JSON.stringify({ total_count: queued });
		}
		if (joined.includes("status=action_required")) {
			return JSON.stringify({ workflow_runs: runs });
		}
		if (joined.includes("/approve")) {
			return "{}";
		}
		throw new Error(`Unexpected gh invocation: ${joined}`);
	};
	return { calls, runGh };
}

describe("findSensitivePaths (#467)", () => {
	it("flags .github/, scripts/, package manifests, and lockfiles", () => {
		const matches = findSensitivePaths([
			"cli/src/commands/open.ts",
			".github/workflows/ci.yml",
			"scripts/approve-fork-ci.mjs",
			"cli/package.json",
			"bun.lock",
			"docs/CHANGELOG.md",
			"cli/pnpm-lock.yaml",
			"tests/requirements.txt",
		]);
		assert.deepEqual(
			matches.map((m) => [m.path, m.category]),
			[
				[".github/workflows/ci.yml", "github-config"],
				["scripts/approve-fork-ci.mjs", "scripts"],
				["cli/package.json", "manifest"],
				["bun.lock", "lockfile"],
				["cli/pnpm-lock.yaml", "lockfile"],
				["tests/requirements.txt", "manifest"],
			],
		);
	});

	it("returns empty for normal source, test, and doc paths", () => {
		assert.deepEqual(
			findSensitivePaths([
				"cli/src/commands/open.ts",
				"cli/src/commands/__tests__/open.test.ts",
				"cli/dist/commands/open.js",
				"docs/CHANGELOG.md",
			]),
			[],
		);
	});
});

describe("parseArgs (#467)", () => {
	it("parses PR number and options", () => {
		const res = parseArgs(["451", "--repo", "flisk-sh/flisk-cli", "--max-queued", "5", "--dry-run", "--json"]);
		assert.equal(res.ok, true);
		assert.deepEqual(res.options, {
			prNumber: 451,
			repo: "flisk-sh/flisk-cli",
			maxQueued: 5,
			dryRun: true,
			json: true,
		});
	});

	it("rejects missing or non-numeric PR numbers and invalid repos", () => {
		assert.equal(parseArgs([]).ok, false);
		assert.equal(parseArgs(["abc"]).ok, false);
		assert.equal(parseArgs(["451", "--repo", "bad repo"]).ok, false);
		assert.equal(parseArgs(["451", "--max-queued", "-1"]).ok, false);
	});
});

describe("approveForkCi (#467)", () => {
	it("approves every action_required run for the current head when no sensitive path is touched", () => {
		const { calls, runGh } = mockGh();
		const res = approveForkCi({ prNumber: 451, runGh });

		assert.equal(res.ok, true);
		assert.equal(res.approved.length, 2);
		assert.deepEqual(
			calls.filter((c) => c.includes("POST")),
			[
				["api", "--method", "POST", "repos/flisk-sh/flisk-cli/actions/runs/101/approve"],
				["api", "--method", "POST", "repos/flisk-sh/flisk-cli/actions/runs/102/approve"],
			],
		);
	});

	it("refuses and names every sensitive path without approving any run", () => {
		const { calls, runGh } = mockGh({
			files: ["cli/src/index.ts", ".github/workflows/ci.yml", "bun.lock"],
		});
		const res = approveForkCi({ prNumber: 451, runGh });

		assert.equal(res.ok, false);
		assert.equal(res.reason, "sensitive-paths");
		assert.deepEqual(
			res.sensitivePaths.map((s) => s.path),
			[".github/workflows/ci.yml", "bun.lock"],
		);
		assert.equal(calls.some((c) => c.includes("POST")), false);
	});

	it("refuses when queued runs exceed the throttle limit", () => {
		const { calls, runGh } = mockGh({ queued: DEFAULT_MAX_QUEUED + 1 });
		const res = approveForkCi({ prNumber: 451, runGh });

		assert.equal(res.ok, false);
		assert.equal(res.reason, "throttle");
		assert.equal(res.queuedCount, DEFAULT_MAX_QUEUED + 1);
		assert.equal(calls.some((c) => c.includes("POST")), false);
	});

	it("does not POST approvals in --dry-run mode", () => {
		const { calls, runGh } = mockGh();
		const res = approveForkCi({ prNumber: 451, dryRun: true, runGh });

		assert.equal(res.ok, true);
		assert.equal(res.dryRun, true);
		assert.equal(res.approved.length, 2);
		assert.equal(calls.some((c) => c.includes("POST")), false);
	});

	it("succeeds cleanly when no action_required runs are pending for the head", () => {
		const { calls, runGh } = mockGh({ runs: [] });
		const res = approveForkCi({ prNumber: 451, runGh });

		assert.equal(res.ok, true);
		assert.deepEqual(res.approved, []);
		assert.match(res.message, /No action_required workflow runs found/);
		assert.equal(calls.some((c) => c.includes("POST")), false);
	});
});
