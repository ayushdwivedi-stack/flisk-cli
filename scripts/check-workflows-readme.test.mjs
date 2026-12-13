// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// Unit tests for the workflows README check in check-workflows-readme.mjs. Run by `make test-shell`.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkWorkflowsReadme } from "./check-workflows-readme.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fixture({ active = ["ci.yml"], disabled = ["codeql.yml"], readmeActive = active, readmeDisabled = disabled } = {}) {
	const root = mkdtempSync(path.join(tmpdir(), "check-workflows-readme-"));
	const workflowsDir = path.join(root, ".github", "workflows");
	const disabledDir = path.join(root, ".github", "workflows-disabled");
	mkdirSync(workflowsDir, { recursive: true });
	mkdirSync(disabledDir, { recursive: true });
	for (const name of active) writeFileSync(path.join(workflowsDir, name), "name: test\n");
	for (const name of disabled) writeFileSync(path.join(disabledDir, name), "name: test\n");
	const readme = [
		"# Disabled workflows",
		"",
		"## Active workflows",
		"",
		...readmeActive.map((name) => `- \`${name}\` — test workflow`),
		"",
		"## Disabled workflows",
		"",
		"| File | Workflow name |",
		"| --- | --- |",
		...readmeDisabled.map((name) => `| \`${name}\` | test workflow |`),
		"",
	].join("\n");
	writeFileSync(path.join(disabledDir, "README.md"), readme);
	return root;
}

test("a clean fixture passes", () => {
	const root = fixture();
	try {
		assert.deepEqual(checkWorkflowsReadme({ root }), []);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("an active workflow missing from the README fails and names it", () => {
	const root = fixture({ active: ["ci.yml", "gel.yml"], readmeActive: ["ci.yml"] });
	try {
		assert.deepEqual(checkWorkflowsReadme({ root }), [
			'active workflows: "gel.yml" is on disk but not listed in the README',
		]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("a README entry with no file on disk fails and names it", () => {
	const root = fixture({ active: ["ci.yml"], readmeActive: ["ci.yml", "gone.yml"] });
	try {
		assert.deepEqual(checkWorkflowsReadme({ root }), [
			'active workflows: "gone.yml" is listed in the README but not present on disk',
		]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("a parked file missing from the disabled table fails and names it", () => {
	const root = fixture({ disabled: ["codeql.yml", "zap.yml"], readmeDisabled: ["codeql.yml"] });
	try {
		assert.deepEqual(checkWorkflowsReadme({ root }), [
			'disabled workflows: "zap.yml" is on disk but not listed in the README',
		]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("a README without the Active section fails", () => {
	const root = fixture();
	try {
		const readmePath = path.join(root, ".github", "workflows-disabled", "README.md");
		writeFileSync(readmePath, "# Disabled workflows\n\n## Disabled workflows\n\n| File | Workflow name |\n| --- | --- |\n| `codeql.yml` | test |\n");
		assert.deepEqual(checkWorkflowsReadme({ root }), [
			'README has no "## Active workflows" section',
		]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("this repo's README passes", () => {
	assert.deepEqual(checkWorkflowsReadme({ root: repoRoot }), []);
});
