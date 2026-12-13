// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { createTempProject, runFlisk, validProjectJson } from "../../test-support/index.js";
import { MASTER_CONFIG_FILES } from "../../utils/constants.js";

const CLI_SPAWN_TIMEOUT_MS = 30_000;

describe("flisk project --check in an empty folder", () => {
  it(
    "does not announce that a project is being initialised",
    () => {
      const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "flisk-check-banner-"));
      try {
        const result = runFlisk(["project", "--check"], { cwd, timeout: CLI_SPAWN_TIMEOUT_MS });
        const output = `${result.stdout}${result.stderr}`;

        expect(result.status).toBe(1);
        expect(output).not.toContain("Initializing");
        expect(output).toContain("Checking the Flisk project configuration");
        // Read-only: the folder is still empty afterwards.
        expect(fs.readdirSync(cwd)).toEqual([]);
      } finally {
        fs.rmSync(cwd, { recursive: true, force: true });
      }
    },
    CLI_SPAWN_TIMEOUT_MS,
  );
});

describe("flisk project --check --quiet", () => {
  const projectJson = validProjectJson({
    name: "quiet-check",
    discoveryPaths: ["services/*/*"],
  });

  it(
    "exits silently when the project configuration is valid",
    () => {
      const cwd = createTempProject({
        projectJson,
        generated: [...MASTER_CONFIG_FILES],
      });
      const result = runFlisk(["project", "--check", "--quiet"], {
        cwd,
        timeout: CLI_SPAWN_TIMEOUT_MS,
      });
      expect(result.status).toBe(0);
      expect(result.stdout).toBe("");
      expect(result.stderr).toBe("");
    },
    CLI_SPAWN_TIMEOUT_MS,
  );

  it(
    "still reports missing configuration",
    () => {
      const cwd = createTempProject({ projectJson });
      const result = runFlisk(["project", "--check", "--quiet"], {
        cwd,
        timeout: CLI_SPAWN_TIMEOUT_MS,
      });
      expect(result.status).toBe(1);
      expect(result.stdout + result.stderr).toContain("Project configuration incomplete");
    },
    CLI_SPAWN_TIMEOUT_MS,
  );

  it(
    "fails when a service.json is skipped due to invalid JSON (#708)",
    () => {
      const cwd = createTempProject({
        projectJson,
        generated: [...MASTER_CONFIG_FILES],
      });
      const badDir = path.join(cwd, "services", "main", "web");
      fs.mkdirSync(badDir, { recursive: true });
      fs.writeFileSync(path.join(badDir, "service.json"), "{bad", "utf8");

      const textResult = runFlisk(["project", "--check"], {
        cwd,
        timeout: CLI_SPAWN_TIMEOUT_MS,
      });
      expect(textResult.status).toBe(1);
      expect(textResult.stdout + textResult.stderr).toContain("services/main/web/service.json");

      const jsonResult = runFlisk(["project", "--check", "--json"], {
        cwd,
        timeout: CLI_SPAWN_TIMEOUT_MS,
      });
      expect(jsonResult.status).toBe(1);
      const parsed = JSON.parse(jsonResult.stdout) as {
        data: { valid: boolean; skipped: Array<{ file: string; reason: string }> };
      };
      expect(parsed.data.valid).toBe(false);
      expect(parsed.data.skipped.length).toBe(1);
      expect(parsed.data.skipped[0]?.file).toBe("services/main/web/service.json");
    },
    CLI_SPAWN_TIMEOUT_MS,
  );
});
