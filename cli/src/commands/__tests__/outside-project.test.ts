// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { createTempDir, runFlisk } from "../../test-support/index.js";

const NETWORK_HINT = /check your network access/;

describe("commands run in an empty directory (#200)", () => {
  it.each([["compose"], ["render"], ["wrangler"]])(
    "flisk export %s --dry-run says there is no project, without the network hint",
    (target) => {
      const result = runFlisk(["export", target, "--dry-run"], {
        cwd: createTempDir("outside-export"),
        timeout: 60_000,
      });
      const output = result.stdout + result.stderr;
      expect(result.status, output).toBe(1);
      expect(output).toContain("Could not find project root (no .flisk/project.json found)");
      expect(output).toContain("flisk project --yes");
      expect(output).not.toMatch(NETWORK_HINT);
    },
  );

  it("flisk info says it is outside a project and exits 0 as a global listing", () => {
    const result = runFlisk(["info"], { cwd: createTempDir("outside-info"), timeout: 60_000 });
    const output = result.stdout + result.stderr;
    expect(result.status, output).toBe(0);
    expect(result.stdout).toMatch(/^Not in a Flisk project; /m);
  });

  it("flisk info --help documents the exit code outside a project", () => {
    const result = runFlisk(["info", "--help"], { cwd: createTempDir("outside-help") });
    expect(result.stdout).toMatch(/outside a (Flisk )?project/i);
  });
});
