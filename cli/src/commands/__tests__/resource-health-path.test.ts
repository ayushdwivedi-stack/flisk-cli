// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resourceCommand } from "../../commands/resource.js";
import { captureExit } from "../../test-support/index.js";
import { clearDiscoveryCache } from "../../utils/discovery-context.js";

const jsonOutput = vi.hoisted(() => ({ createJsonEmitter: vi.fn() }));
vi.mock("../../utils/json-output.js", () => ({ ...jsonOutput }));

const originalCwd = process.cwd();

// #628: `flisk resource --health-path` wrote values the service schema rejects, so `flisk config verify` failed after a
// create that reported success. The value is now checked with the schema's pattern before any file is written.
describe("--health-path on resource create", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "flisk-health-path-test-"));
    mkdirSync(join(tempDir, ".flisk"), { recursive: true });
    writeFileSync(
      join(tempDir, ".flisk", "project.json"),
      JSON.stringify({
        version: "1.0.0",
        project: { name: "test", version: "1.0.0" },
        phases: Object.fromEntries(
          ["pre_alpha", "alpha", "beta", "out_of_scope"].map((name) => [
            name,
            { name, description: "", enabledStacks: [] },
          ]),
        ),
        optional_infra: {
          monitoring: false,
          elk: false,
          golden_image: false,
          verdaccio: false,
        },
        discovery: { paths: ["services/**"] },
      }),
    );
    process.chdir(tempDir);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(tempDir, { recursive: true, force: true });
    clearDiscoveryCache();
  });

  // Command errors exit the process; capture the output instead of ending the test run.
  async function run(args: string[]): Promise<{ exitCode: number | undefined; output: string }> {
    const lines: string[] = [];
    const error = vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
      lines.push(parts.map(String).join(" "));
    });
    const log = vi.spyOn(console, "log").mockImplementation((...parts: unknown[]) => {
      lines.push(parts.map(String).join(" "));
    });
    const { exit } = captureExit();
    try {
      await resourceCommand
        .parseAsync(
          [
            "node",
            "flisk",
            "gateway",
            "--type",
            "bring-your-own",
            "--stack",
            "main",
            "--image",
            "nginx",
            "--yes",
            ...args,
          ],
          { from: "node" },
        )
        .catch(() => {});
      const exitCode = exit.mock.calls[0]?.[0] as number | undefined;
      return { exitCode, output: lines.join("\n") };
    } finally {
      error.mockRestore();
      log.mockRestore();
      exit.mockRestore();
      clearDiscoveryCache();
    }
  }

  const serviceJson = () => join(tempDir, "services", "main", "gateway", "service.json");

  it("refuses a path with a space: exits 1, names the value and writes no service.json", async () => {
    const { exitCode, output } = await run(["--health-path", "bad path"]);
    expect(exitCode).toBe(1);
    expect(output).toContain(
      "--health-path must be a path such as /health (no spaces, line breaks or YAML syntax)",
    );
    expect(output).toContain("Try --health-path /health");
    expect(existsSync(serviceJson())).toBe(false);
  });

  it("refuses a value without a leading slash and suggests the slashed form, writing nothing", async () => {
    const { exitCode, output } = await run(["--health-path", "health"]);
    expect(exitCode).toBe(1);
    expect(output).toContain("Try --health-path /health");
    expect(existsSync(serviceJson())).toBe(false);
  });

  it("refuses the bad value under --dry-run too, and writes nothing", async () => {
    const { exitCode, output } = await run(["--health-path", "bad path", "--dry-run"]);
    expect(exitCode).toBe(1);
    expect(output).toContain("--health-path must be a path such as /health");
    expect(existsSync(serviceJson())).toBe(false);
  });

  it("keeps a valid path exactly as typed", async () => {
    const { exitCode } = await run(["--health-path", "/healthz"]);
    expect(exitCode).toBeUndefined();
    expect(JSON.parse(readFileSync(serviceJson(), "utf-8")).healthCheckPath).toBe("/healthz");
  });
});
