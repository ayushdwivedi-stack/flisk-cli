// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const { scripts } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("npm install leaves the checkout's hooksPath alone", (t) => {
  const checkout = mkdtempSync(join(tmpdir(), "flisk-install-git-hooks-"));
  t.after(() => rmSync(checkout, { recursive: true, force: true }));
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  const opts = { cwd: checkout, env, encoding: "utf8", timeout: 30_000 };

  execFileSync("git", ["init", "-q"], opts);
  execFileSync("git", ["config", "--local", "core.hooksPath", "user-hooks"], opts);
  mkdirSync(join(checkout, ".githooks"));
  writeFileSync(
    join(checkout, "package.json"),
    JSON.stringify({
      name: "flisk-hooks-fixture",
      version: "1.0.0",
      scripts: { prepare: scripts.prepare },
    }),
  );
  // npm is a .cmd shim on Windows. The arguments are fixed.
  execFileSync("npm", ["install", "--package-lock=false", "--no-audit", "--no-fund"], {
    ...opts,
    shell: process.platform === "win32",
  });

  const hooksPath = execFileSync("git", ["config", "--local", "--get", "core.hooksPath"], opts);
  assert.equal(hooksPath.trim(), "user-hooks");
});
