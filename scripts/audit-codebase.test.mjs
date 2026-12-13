// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// Unit tests for scripts/audit-codebase.sh. Run by `make test-shell`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.resolve(__dirname, "audit-codebase.sh");

function findBash() {
	if (process.platform === "win32") {
		const isBash = (p) => {
			if (!p || !existsSync(p)) return false;
			const base = path.basename(p).toLowerCase();
			return base === "bash" || base === "bash.exe";
		};
		const candidates = [
			process.env.SHELL,
			"C:\\Program Files\\Git\\bin\\bash.exe",
			"C:\\Program Files\\Git\\usr\\bin\\bash.exe",
			process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Git", "bin", "bash.exe"),
			process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Git", "bin", "bash.exe"),
			process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "Git", "bin", "bash.exe"),
		].filter(Boolean);
		for (const candidate of candidates) {
			if (isBash(candidate)) return candidate;
		}
	}
	return "bash";
}

function runAudit(t, fixture) {
	const cwd = mkdtempSync(path.join(tmpdir(), "audit-test-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));

	for (const [relativePath, content] of Object.entries(fixture)) {
		const file = path.join(cwd, relativePath);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, content);
	}

	const stdout = execFileSync(findBash(), [SCRIPT_PATH], {
		cwd,
		encoding: "utf8",
		env: { ...process.env, NO_COLOR: "1" },
	});
	const reportName = readdirSync(cwd).find((name) => name.startsWith("codebase-audit-report-") && name.endsWith(".md"));
	assert.ok(reportName, "audit report markdown file must be generated");
	const reportContent = readFileSync(path.join(cwd, reportName), "utf8");
	return { stdout, reportContent };
}

function assertMarkerCounts({ stdout, reportContent }, { cli, discovery = 0, engine = 0 }) {
	const total = cli + discovery + engine;
	const reportLines = reportContent.split("\n");
	assert.ok(reportLines.includes(`- **Total markers found:** ${total}`));
	assert.ok(reportLines.includes(`- **CLI (User-facing):** ${cli}`));
	assert.ok(reportLines.includes(`- **Discovery:** ${discovery}`));
	assert.ok(reportLines.includes(`- **Engine:** ${engine}`));
	assert.ok(stdout.split("\n").includes(`Total markers found: ${total}`));
}

test("asserts report lists only the file with TODO when clean file is also present", (t) => {
	const audit = runAudit(t, {
		"cli/src/dirty.ts": "// TODO: implement this feature\n",
		"cli/src/clean.ts": "export const greeting = 'hello';\n",
	});

	assertMarkerCounts(audit, { cli: 1 });
	assert.match(audit.reportContent, /cli\/src\/dirty\.ts/);
	assert.doesNotMatch(audit.reportContent, /clean\.ts/);
	assert.match(audit.stdout, /cli\/src\/dirty\.ts/);
	assert.doesNotMatch(audit.stdout, /clean\.ts/);
});

test("ignores DEBUG and counts a real BUG marker", (t) => {
	const audit = runAudit(t, {
		"cli/src/markers.ts":
			"// DEBUG debugger debug_log TODO_LIST FIXME_LATER XXX_VALUE HACK_FLAG\n// BUG: handle edge case\n",
	});

	assertMarkerCounts(audit, { cli: 1 });
	assert.match(audit.reportContent, /2:\/\/ BUG: handle edge case/);
	assert.doesNotMatch(audit.reportContent, /DEBUG|TODO_LIST/);
});

test("reports zero findings in a clean workspace", (t) => {
	const audit = runAudit(t, {
		"cli/src/clean.ts": "export const ready = true;\n",
		"runtime/discovery/clean.py": "def run():\n    pass\n",
		"runtime/engine/clean.star": "def main():\n    pass\n",
	});

	assertMarkerCounts(audit, { cli: 0 });
	assert.match(audit.reportContent, /No findings/);
	assert.doesNotMatch(audit.stdout, /Directory not found/);
	assert.match(audit.stdout, /No technical debt markers found!/);
});

test("counts marker occurrences within a single file rather than only marked files", (t) => {
	const audit = runAudit(t, {
		"cli/src/multi.ts": "// TODO: first task\nconst a = 1;\n// FIXME: second task\n",
	});

	assertMarkerCounts(audit, { cli: 2 });
});

test("categorizes markers across CLI, discovery, and engine", (t) => {
	const audit = runAudit(t, {
		"cli/src/feature.tsx": "// FIXME: fix alignment\n",
		"runtime/discovery/scanner.py": "# BUG: handle edge case\n",
		"runtime/discovery/clean.py": "x = 10\n",
		"runtime/engine/pipeline.star": "# HACK: workaround upstream\n",
	});

	assertMarkerCounts(audit, { cli: 1, discovery: 1, engine: 1 });
	assert.match(audit.reportContent, /cli\/src\/feature\.tsx/);
	assert.match(audit.reportContent, /runtime\/discovery\/scanner\.py/);
	assert.match(audit.reportContent, /runtime\/engine\/pipeline\.star/);
	assert.doesNotMatch(audit.reportContent, /clean\.py/);
});
