// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// Checks .github/workflows-disabled/README.md against the workflow directories (#235). The "Active workflows" list must
// equal `ls .github/workflows/*.yml`, and the "Disabled workflows" table must list every file parked in
// .github/workflows-disabled/ (README.md itself excepted), so the README cannot drift from what GitHub actually runs.
//   node scripts/check-workflows-readme.mjs [--root <repo dir>]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ACTIVE_HEADING = "## Active workflows";
const DISABLED_HEADING = "## Disabled workflows";

// The README section under `heading`, up to the next `## ` heading or the end of the file.
export function sectionOf(readme, heading) {
	const start = readme.indexOf(heading);
	if (start === -1) return null;
	const rest = readme.slice(start + heading.length);
	const next = rest.search(/^## /m);
	return next === -1 ? rest : rest.slice(0, next);
}

// Backticked workflow filenames listed as bullets (`- `ci.yml``) in the Active section.
export function activeListed(readme) {
	const section = sectionOf(readme, ACTIVE_HEADING);
	if (section === null) return null;
	return [...section.matchAll(/^- `([A-Za-z0-9_.-]+\.ya?ml)`/gm)].map((m) => m[1]);
}

// Backticked filenames in the first column of the Disabled table (`| `foo.yml` | ...`).
export function disabledListed(readme) {
	const section = sectionOf(readme, DISABLED_HEADING);
	if (section === null) return null;
	return [...section.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]);
}

function missingExtra(label, listed, actual) {
	const problems = [];
	const listedSet = new Set(listed);
	const actualSet = new Set(actual);
	for (const name of actual.filter((n) => !listedSet.has(n)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))
		problems.push(`${label}: "${name}" is on disk but not listed in the README`);
	for (const name of listed.filter((n) => !actualSet.has(n)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))
		problems.push(`${label}: "${name}" is listed in the README but not present on disk`);
	if (new Set(listed).size !== listed.length)
		problems.push(`${label}: the README lists a file twice`);
	return problems;
}

// Every problem with the README against the two workflow directories. Returns messages; an empty list passes.
export function checkWorkflowsReadme({ root }) {
	const problems = [];
	const readmePath = path.join(root, ".github", "workflows-disabled", "README.md");
	const workflowsDir = path.join(root, ".github", "workflows");
	const disabledDir = path.join(root, ".github", "workflows-disabled");
	let readme;
	try {
		readme = readFileSync(readmePath, "utf8");
	} catch {
		return [`cannot read ${path.relative(root, readmePath)}`];
	}
	const active = activeListed(readme);
	if (active === null) {
		problems.push(`README has no "${ACTIVE_HEADING}" section`);
	} else if (existsSync(workflowsDir)) {
		const actual = readdirSync(workflowsDir)
			.filter((f) => /\.ya?ml$/.test(f))
			.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
		problems.push(...missingExtra("active workflows", active, actual));
	}
	const disabled = disabledListed(readme);
	if (disabled === null) {
		problems.push(`README has no "${DISABLED_HEADING}" section`);
	} else if (existsSync(disabledDir)) {
		const actual = readdirSync(disabledDir)
			.filter((f) => f !== "README.md")
			.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
		problems.push(...missingExtra("disabled workflows", disabled, actual));
	}
	return problems;
}

function main(argv) {
	const args = {
		root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
	};
	for (let i = 0; i < argv.length; i += 1) {
		if (argv[i] === "--root") args.root = path.resolve(argv[++i]);
		else throw new Error(`unknown argument: ${argv[i]}`);
	}
	const problems = checkWorkflowsReadme(args);
	for (const problem of problems)
		console.error(`check-workflows-readme: ${problem}`);
	if (problems.length > 0) {
		console.error(
			`check-workflows-readme: ${problems.length} problem(s) (.github/workflows-disabled/README.md)`,
		);
		return 1;
	}
	console.log(
		"check-workflows-readme: active and disabled workflow lists match the directories",
	);
	return 0;
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	process.exitCode = main(process.argv.slice(2));
}
