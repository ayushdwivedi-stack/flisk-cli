// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createFliskTools } from "../../mcp/tools.js";
import { DOCTOR_SCHEMA_VERSION } from "../doctor-report.js";
import {
  isMachineOutputEnvelope,
  type MachineOutputEnvelope,
  SCHEMA_VERSION,
} from "../machine-output.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const cliBin = path.join(repoRoot, "cli", "bin", "flisk.js");

const MASTER_CONFIG_FILES = [
  "TILT_TECH_STACK.star",
  "TILT_RESOURCE_DEFAULTS.star",
  "spec.master",
  "docker-compose.yml",
];

describe("machine output contract: every --json command emits the standard envelope", () => {
  let projectRoots: string[] = [];

  afterEach(() => {
    for (const projectRoot of projectRoots) {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
    projectRoots = [];
  });

  function createProject(): string {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), "flisk-machine-contract-"));
    projectRoots.push(projectRoot);

    // .flisk/project.json
    fs.mkdirSync(path.join(projectRoot, ".flisk"), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, ".flisk", "project.json"),
      JSON.stringify({ project: { name: "test-project" } }),
    );

    // Master config files in .flisk/.flisk-out
    const outDir = path.join(projectRoot, ".flisk", ".flisk-out");
    fs.mkdirSync(outDir, { recursive: true });
    for (const file of MASTER_CONFIG_FILES) {
      fs.writeFileSync(path.join(outDir, file), "# generated\n");
    }

    // A sample service: services/shop/api
    const apiDir = path.join(projectRoot, "services", "shop", "api");
    fs.mkdirSync(apiDir, { recursive: true });
    fs.writeFileSync(
      path.join(apiDir, "service.json"),
      JSON.stringify({
        appName: "api",
        appType: "backend",
        stack: "shop",
        port: 4000,
        schemaVersion: 1,
      }),
    );

    return projectRoot;
  }

  function runCli(args: string[], cwd: string) {
    return spawnSync(process.execPath, [cliBin, ...args], {
      cwd,
      encoding: "utf-8",
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    });
  }

  function assertStandardEnvelope(stdout: string): MachineOutputEnvelope {
    expect(stdout, "stdout must be a single compact JSON line").toMatch(/^[^\r\n]+\r?\n$/);
    const parsed = JSON.parse(stdout);

    expect(isMachineOutputEnvelope(parsed)).toBe(true);
    const envelope = parsed as MachineOutputEnvelope;
    expect(Object.keys(envelope).sort()).toEqual(["data", "errors", "schemaVersion"].sort());
    expect(envelope.schemaVersion).toBe(SCHEMA_VERSION);
    expect(Array.isArray(envelope.errors)).toBe(true);
    for (const err of envelope.errors) {
      expect(typeof err.code).toBe("string");
      expect(typeof err.message).toBe("string");
    }
    return envelope;
  }

  it.each([
    ["stacks", ["stacks", "--json"]],
    ["resources", ["resources", "--json"]],
    ["status", ["status", "--json"]],
    ["networks", ["networks", "--json"]],
    ["down", ["down", "--dry-run", "--json"]],
    ["up --dry-run", ["up", "--dry-run", "--json"]],
    ["logs", ["logs", "--json"]],
    ["config verify", ["config", "verify", "--json"]],
    ["distribute board", ["distribute", "board", "--json"]],
    ["distribute status", ["distribute", "status", "--json"]],
    ["version", ["version", "--json"]],
    ["agent list", ["agent", "list", "--json"]],
    ["projects", ["projects", "--json"]],
    ["info", ["info", "--json"]],
    ["projects --stale", ["projects", "--stale", "--json"]],
    ["create --dry-run", ["create", "contract-app", "--dry-run", "--json"]],
    ["project --list", ["project", "--list", "--json"]],
    ["wait", ["wait", "--json", "--timeout", "1"]],
    ["tool list", ["tool", "list", "--json"]],
    ["runtime --check-assets", ["runtime", "--check-assets", "--json"]],
    ["repos list", ["repos", "list", "--json"]],
  ])(
    "command '%s' emits standard machine envelope with schemaVersion, data, errors in one compact line",
    (_, args) => {
      const projectRoot = createProject();
      const result = runCli(args, projectRoot);
      const envelope = assertStandardEnvelope(result.stdout);
      expect(envelope.schemaVersion).toBe(1);
    },
    60_000,
  );

  // `doctor --json` has its own schemaVersion 2 (skipped checks report `didPass: null`, #214);
  // apart from the version it keeps the standard envelope shape.
  it("command 'doctor' and MCP 'doctor' emit the documented schemaVersion 2 envelope", async () => {
    const projectRoot = createProject();
    const result = runCli(["doctor", "--json", "--no-ping"], projectRoot);
    expect(result.stdout, "stdout must be a single compact JSON line").toMatch(/^[^\r\n]+\r?\n$/);
    const envelope = JSON.parse(result.stdout);
    expect(Object.keys(envelope).sort()).toEqual(["data", "errors", "schemaVersion"].sort());
    expect(envelope.schemaVersion).toBe(DOCTOR_SCHEMA_VERSION);
    expect(Array.isArray(envelope.errors)).toBe(true);

    const tools = createFliskTools(async (args, options) => {
      const run = runCli(args, options?.cwd ?? projectRoot);
      return {
        exitCode: run.status,
        stdout: run.stdout ?? "",
        stderr: run.stderr ?? "",
      };
    });
    const doctorTool = tools.find((tool) => tool.name === "doctor");
    expect(doctorTool).toBeDefined();
    const mcpResult = await doctorTool?.handler({ projectPath: projectRoot, noPing: true });
    const mcpEnvelope = mcpResult?.data as { schemaVersion?: unknown };
    expect(mcpEnvelope.schemaVersion).toBe(envelope.schemaVersion);
    expect(mcpEnvelope.schemaVersion).toBe(DOCTOR_SCHEMA_VERSION);
  }, 60_000);

  it("documents per-command schemaVersion in machine-readable-cli.md, doctor-contract.md, and doctor --help", () => {
    const projectRoot = createProject();
    const machineDoc = fs.readFileSync(
      path.join(repoRoot, "docs", "reference", "machine-readable-cli.md"),
      "utf-8",
    );
    expect(machineDoc).toMatch(/per[- ]command/i);
    expect(machineDoc).toContain("(command, schemaVersion)");
    expect(machineDoc).toContain(`\`schemaVersion: ${DOCTOR_SCHEMA_VERSION}\``);
    expect(machineDoc).toContain(`\`schemaVersion: ${SCHEMA_VERSION}\``);

    const doctorDoc = fs.readFileSync(
      path.join(repoRoot, "docs", "reference", "doctor-contract.md"),
      "utf-8",
    );
    expect(doctorDoc).toContain(`schemaVersion: ${DOCTOR_SCHEMA_VERSION}`);
    expect(doctorDoc).toMatch(/1\s*→\s*2/);
    expect(doctorDoc).toMatch(/MCP `doctor`/);

    const help = runCli(["doctor", "--help"], projectRoot);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain(`schemaVersion ${DOCTOR_SCHEMA_VERSION}`);
    expect(help.stdout).toMatch(/per[- ]command/i);
  }, 60_000);

  it("documents one usage-error exit code for unknown commands in both modes (#644)", () => {
    const machineDoc = fs.readFileSync(
      path.join(repoRoot, "docs", "reference", "machine-readable-cli.md"),
      "utf-8",
    );
    expect(machineDoc).not.toContain("unknown command is the exception");
    expect(machineDoc).toContain("exits `2` in both modes");
    expect(machineDoc).toContain("including an unknown command");
  });
});
