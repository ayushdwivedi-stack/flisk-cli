// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { createProgram } from "../../program.js";
import { createTempProject, parseEnvelope, runFlisk } from "../../test-support/index.js";
import {
  absoluteProjectArgs,
  PROJECT_OPTION_DESCRIPTION,
  PROJECT_OPTION_FLAGS,
} from "../../utils/project-resolution.js";

function projectJsonFixture(name: string): Record<string, unknown> {
  return {
    version: "1.0",
    project: { name, version: "1.0.0" },
    phases: {
      pre_alpha: { name: "Pre-Alpha", description: "", enabledStacks: ["app"] },
      alpha: { name: "Alpha", description: "", enabledStacks: [] },
      beta: { name: "Beta", description: "", enabledStacks: [] },
      out_of_scope: { name: "Out of Scope", description: "", enabledStacks: [] },
    },
    optional_infra: {
      monitoring: false,
      elk: false,
      debezium: false,
      golden_image: false,
      verdaccio: false,
    },
    discovery: { paths: ["services/*/*"] },
  };
}

function project(): string {
  return createTempProject({
    projectJson: projectJsonFixture("parity-fixture"),
    stacks: { app: { gateway: { appType: "backend", port: 3100 } } },
    resources: { "worker/queue": { appType: "worker" } },
  });
}

function outside(): string {
  return createTempProject({ projectJson: null });
}

function realpath(path: string): string {
  // macOS temp dirs are symlinked; Commander resolves the value against process.cwd().
  return realpathSync(path);
}

describe("shared --project option parity", () => {
  const cases: Array<{
    name: string;
    args: string[];
    json: boolean;
    expectFailure?: string;
    /** The outcome depends on whether Tilt is installed; only the project root resolution is asserted. */
    tiltDependent?: boolean;
  }> = [
    { name: "stacks", args: ["stacks", "--json"], json: true },
    { name: "resources", args: ["resources", "--json"], json: true },
    { name: "networks", args: ["networks", "--json"], json: true },
    { name: "doctor", args: ["doctor", "--json"], json: true },
    { name: "config", args: ["config", "verify", "--json"], json: true },
    {
      name: "config regenerate",
      args: ["config", "regenerate", "--dry-run", "--json"],
      json: true,
    },
    {
      name: "config migrate",
      args: ["config", "migrate", "--json"],
      json: false,
      expectFailure: "required field is missing",
    },
    {
      name: "config explain",
      args: ["config", "explain", ".flisk/project.json", "--json"],
      json: true,
    },
    {
      name: "config enable-infra",
      args: ["config", "enable-infra", "monitoring", "--json"],
      json: true,
    },
    {
      name: "config disable-infra",
      args: ["config", "disable-infra", "monitoring", "--json"],
      json: true,
    },
    {
      name: "down",
      args: ["down", "--dry-run", "--json"],
      json: false,
      // Without Tilt the dry run fails at the Tilt check; with it, it succeeds. Either way --project resolved the root.
      tiltDependent: true,
    },
    {
      name: "restart",
      args: ["restart", "gateway", "--json"],
      json: false,
      expectFailure: "Could not reach Tilt on port",
    },
    { name: "status", args: ["status", "--json"], json: true },
    {
      name: "logs",
      args: ["logs", "--json"],
      json: false,
      tiltDependent: true,
    },
    { name: "connect", args: ["connect", "claude", "--dry-run", "--json"], json: true },
    { name: "up", args: ["up", "--dry-run", "--json"], json: true },
  ];

  for (const { name, args, json, expectFailure, tiltDependent } of cases) {
    it(`flisk ${name} --project <path> resolves another project's root`, () => {
      const root = realpath(project());
      const cwd = realpath(outside());
      const result = runFlisk([...args, "--project", root], { cwd });
      const combined = `${result.stdout}\n${result.stderr}`;

      expect(combined, combined).not.toContain("unknown option");
      expect(combined, combined).not.toContain("Could not find project root");
      if (tiltDependent) return;
      if (expectFailure) {
        expect(combined, combined).toContain(expectFailure);
        return;
      }
      if (json) {
        const envelope = parseEnvelope(result.stdout);
        expect(envelope.errors, combined).toEqual([]);
      }
      if (name === "status") {
        const data = parseEnvelope(result.stdout).data;
        expect(data.stacks, combined).toMatchObject([{ name: "app", resourceCount: 1 }]);
        expect(data.resourceCount, combined).toBe(2);
      }
      if (name === "stacks") {
        expect(parseEnvelope(result.stdout).data.stacks, combined).toEqual([
          { name: "app", resourceCount: 1 },
        ]);
      }
      if (name === "resources") {
        const resources = parseEnvelope(result.stdout).data.resources as Array<{ name: string }>;
        expect(
          resources.map((r) => r.name),
          combined,
        ).toEqual(["gateway", "queue"]);
      }
      if (name === "connect") {
        expect(JSON.stringify(parseEnvelope(result.stdout).data), combined).toContain(
          join(root, ".mcp.json"),
        );
      }
    }, 30_000);
  }

  it("flisk config verify --json --project /nonexistent writes a machine error envelope", () => {
    const result = runFlisk(["config", "verify", "--json", "--project", "/nonexistent"], {
      cwd: outside(),
    });
    expect(result.status).toBe(1);
    const envelope = parseEnvelope(result.stdout);
    expect(envelope.data).toBeNull();
    expect(envelope.errors[0].message).toContain("No Flisk project at /nonexistent");
  });

  it("rejects an explicitly empty --project value", () => {
    for (const args of [
      ["stacks", "--json", "--project", ""],
      ["config", "verify", "--json", "--project", ""],
    ]) {
      const result = runFlisk(args, { cwd: outside() });
      expect(result.status, `${args.join(" ")}: ${result.stdout}${result.stderr}`).toBe(2);
      const envelope = parseEnvelope(result.stdout);
      expect(envelope.data).toBeNull();
      expect(envelope.errors[0].message).toContain("Missing value for --project");
    }
  });

  it("connect --global --project is rejected by connect's own validation", () => {
    const root = project();
    const result = runFlisk(
      ["connect", "claude", "--global", "--project", root, "--dry-run", "--json"],
      { cwd: outside() },
    );
    expect(result.status).toBe(2);
    const envelope = parseEnvelope(result.stdout);
    expect(envelope.errors[0].message).toBe("Choose one of --project and --global");
  });

  it("connect rejects an invalid --project with its own error", () => {
    const result = runFlisk(
      ["connect", "claude", "--project", "/nonexistent", "--dry-run", "--json"],
      { cwd: outside() },
    );
    expect(result.status).toBe(1);
    const envelope = parseEnvelope(result.stdout);
    expect(envelope.errors[0].message).toContain("No Flisk project at /nonexistent");
  });

  it("rewrites a dash-prefixed --project value for the detached up child", () => {
    const cwd = realpath(outside());
    expect(absoluteProjectArgs(["up", "--project", "-app", "--wait"], cwd)).toEqual([
      "up",
      "--project",
      join(cwd, "-app"),
      "--wait",
    ]);
  });

  it("rewrites a relative --project to the absolute path for the detached up child", () => {
    const cwd = realpath(outside());
    const root = realpath(project());
    const rel = relative(cwd, root);
    const expected = join(cwd, rel);
    expect(absoluteProjectArgs(["up", "--project", rel, "--wait"], cwd)).toEqual([
      "up",
      "--project",
      expected,
      "--wait",
    ]);
    expect(absoluteProjectArgs(["up", `--project=${rel}`, "--wait"], cwd)).toEqual([
      "up",
      `--project=${expected}`,
      "--wait",
    ]);
  });

  it("flisk up --wait --project <relative path> targets the fixture project", () => {
    const root = project();
    const cwd = outside();
    const rel = relative(cwd, root);
    const result = runFlisk(
      ["up", "--wait", "--dry-run", "--project", rel, "--wait-timeout", "10", "--json"],
      {
        cwd,
        timeout: 20_000,
      },
    );
    const combined = `${result.stdout}\n${result.stderr}`;
    expect(combined).not.toContain("No Flisk project at");
    expect(combined).not.toContain("Could not find project root");
    expect(combined).not.toContain("No such file or directory");
  }, 30_000);

  it("flisk up --wait --project ./nested/app resolves against caller cwd rather than post-chdir root", () => {
    const parent = outside();
    const nestedRoot = join(parent, "nested", "app");
    mkdirSync(join(nestedRoot, ".flisk"), { recursive: true });
    mkdirSync(join(nestedRoot, "services", "app", "gateway"), { recursive: true });
    writeFileSync(
      join(nestedRoot, ".flisk", "project.json"),
      `${JSON.stringify(projectJsonFixture("nested-parity-fixture"))}\n`,
    );
    writeFileSync(
      join(nestedRoot, "services", "app", "gateway", "service.json"),
      `${JSON.stringify({ appName: "gateway", stack: "app", appType: "backend", port: 3100 })}\n`,
    );
    const result = runFlisk(
      ["up", "--wait", "--dry-run", "--project", "./nested/app", "--wait-timeout", "10", "--json"],
      {
        cwd: parent,
        timeout: 20_000,
      },
    );
    const combined = `${result.stdout}\n${result.stderr}`;
    expect(combined).not.toContain("No Flisk project at");
    expect(combined).not.toContain("Could not find project root");
    expect(combined).not.toContain("No such file or directory");
  }, 30_000);

  it("connect rejects empty --project '' with exit 2", () => {
    const cwd = outside();
    const result = runFlisk(["connect", "claude", "--project", ""], { cwd });
    expect(result.status).toBe(2);
    expect(`${result.stdout}\n${result.stderr}`).toContain("Missing value for --project <path>");
  });

  it("lists --project <path> in every affected help", () => {
    const cwd = outside();
    for (const { name, args } of cases) {
      const command = args[0] as string;
      const result = runFlisk([command, "--help"], { cwd, env: { NO_COLOR: "1" } });
      const text = `${result.stdout}\n${result.stderr}`;
      const flag = name === "connect" ? "--project [path]" : "--project <path>";
      expect(text, `${name} help`).toContain(flag);
    }
  });

  it("never creates a project directory when --project points to a missing folder (#726)", () => {
    const program = createProgram();
    // Every visible --project option across commands selects an existing project (never creates/clones).
    const allCommands = [...program.commands, ...program.commands.flatMap((cmd) => cmd.commands)];
    for (const cmd of allCommands) {
      const opt = cmd.options.find((candidate) => candidate.long === "--project");
      if (!opt) continue;
      expect(opt.flags, `${cmd.name()} --project flags`).not.toContain("<dir>");
      expect(opt.description.toLowerCase(), `${cmd.name()} --project description`).not.toMatch(
        /\b(clone|create)\b/,
      );
    }
    const osOption = program.commands
      .find((cmd) => cmd.name() === "os")
      ?.options.find((candidate) => candidate.long === "--project");
    expect(osOption?.flags).toBe(PROJECT_OPTION_FLAGS);
    expect(osOption?.description).toBe(PROJECT_OPTION_DESCRIPTION);

    const base = outside();
    const checks: Array<[string, string[]]> = [
      ["root", ["--project"]],
      ["status", ["status", "--json", "--project"]],
      ["stacks", ["stacks", "--json", "--project"]],
      ["resources", ["resources", "--json", "--project"]],
      ["networks", ["networks", "--json", "--project"]],
      ["up", ["up", "--dry-run", "--json", "--project"]],
      ["down", ["down", "--dry-run", "--json", "--project"]],
      ["os", ["os", "--json", "--project"]],
      ["config verify", ["config", "verify", "--json", "--project"]],
    ];
    for (const [label, prefix] of checks) {
      const missing = join(base, `never-create-${label.replace(/\s+/g, "-")}`);
      runFlisk([...prefix, missing], { cwd: base });
      expect(existsSync(missing), `${label} must not create ${missing}`).toBe(false);
    }
  }, 30_000);
});
