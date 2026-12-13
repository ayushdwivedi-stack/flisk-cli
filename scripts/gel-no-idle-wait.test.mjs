// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

// GEL waits up to 10 minutes, on its own runner, for every check on the head commit that docs/gel.json does not ignore.
// The ci.yml checks gate the merge through "📋 Summary", so GEL must not wait for any of them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("GEL ignores every ci.yml check, so it never idles while CI runs", () => {
	const ignored = JSON.parse(read("docs/gel.json")).checks_green.ignore;
	const jobs = Object.values(parse(read(".github/workflows/ci.yml")).jobs).map((job) => job.name);
	assert.deepEqual(jobs.filter((name) => !ignored.includes(name)), []);
});
