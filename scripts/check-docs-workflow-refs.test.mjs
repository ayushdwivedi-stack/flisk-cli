// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

function* filesIn(directory) {
  for (const entry of readdirSync(path.join(root, directory), { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* filesIn(file);
    else if (entry.isFile() && /\.(?:md|txt|sh|mjs|js|ts|py|ya?ml)$/.test(file)) yield file;
  }
}

test("documented gh workflow run filenames are registered in .github/workflows", () => {
  const active = new Set(readdirSync(path.join(root, ".github/workflows")));
  const missing = [];
  for (const directory of ["docs", ".claude/skills", "scripts"]) {
    for (const file of filesIn(directory)) {
      const lines = readFileSync(path.join(root, file), "utf8").split("\n");
      for (const [index, line] of lines.entries()) {
        // Check literal filenames, including quoted arguments, in prose and code samples.
        for (const match of line.matchAll(/\bgh\s+workflow\s+run\s+["']?([\w.-]+\.ya?ml)(?=["'`\s<>=;|&)]|$)/g)) {
          if (!active.has(match[1])) missing.push(`${file}:${index + 1}: ${match[1]}`);
        }
      }
    }
  }
  assert.deepEqual(missing, []);
});
