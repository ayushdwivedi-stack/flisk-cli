// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
/**
 * `--json` on the commands that change a project: eject, stack, resource, project and the config subcommands. Each case
 * spawns the built CLI, so stdout is exactly what an agent reads (an in-process run would not see a write that bypasses
 * the console), and so Commander's kept option values cannot leak between cases. parseEnvelope asserts one line.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createTempDir,
  createTempProject,
  parseEnvelope,
  runFlisk,
  validProjectJson,
} from "../../test-support/index.js";
import { deriveProjectName } from "../../utils/validation.js";
import { TILT_UP_COMMAND } from "../eject.js";

const VALID_PROJECT_JSON = validProjectJson({
  name: "json-test",
  version: "1.0",
  discoveryPaths: ["services/*/*"],
});

/** A valid project with generated Tilt files and one backend in the `api` stack. */
const configured = (extra: Parameters<typeof createTempProject>[0] = {}) =>
  createTempProject({
    projectJson: VALID_PROJECT_JSON,
    stacks: { api: { gateway: { appType: "backend", port: 4100 } } },
    generated: { Tiltfile: "# generated\n" },
    ...extra,
  });

// A closed stdin makes a prompt that --json failed to skip end the run instead of hanging it.
const json = (args: string[], cwd: string) =>
  runFlisk([...args, "--json"], { cwd, input: "", timeout: 120_000 });

const readJson = (file: string) => JSON.parse(readFileSync(file, "utf-8"));

/**
 * Stdout is the envelope line and nothing else (parseEnvelope trims, so it would let a stray blank line through), and the
 * human output goes to stderr without colour.
 */
function expectQuietStdout(result: { stdout: string; stderr: string }): void {
  expect(result.stdout).toMatch(/^\{[^\n]*\}\n$/);
  expect(result.stderr).not.toMatch(/^\{/m);
  expect(result.stderr).not.toContain("\u001b[");
}

describe("flisk eject --json", () => {
  it("writes EJECTED.md without a prompt and reports the generated files it left alone", () => {
    const root = configured();
    const result = json(["eject"], root);
    expect(result.status).toBe(0);
    expectQuietStdout(result);
    expect(result.stderr).toContain("Wrote EJECTED.md");
    expect(parseEnvelope(result.stdout)).toEqual({
      schemaVersion: 1,
      data: {
        dryRun: false,
        created: true,
        wouldCreate: [],
        ejectedFile: "EJECTED.md",
        generatedFiles: [".flisk/.flisk-out/Tiltfile"],
        userFiles: [],
        tiltUpCommand: TILT_UP_COMMAND,
        runtime: "container",
      },
      errors: [],
    });
    expect(existsSync(join(root, "EJECTED.md"))).toBe(true);

    // A second run leaves the existing file and says so.
    const again = parseEnvelope(json(["eject"], root).stdout);
    expect(again.data.created).toBe(false);
  }, 120_000);

  it("reports the plan of a dry run and writes nothing", () => {
    const root = configured({ files: { Tiltfile: "# mine\n" } });
    const result = json(["eject", "--dry-run"], root);
    expect(result.status).toBe(0);
    expect(parseEnvelope(result.stdout).data).toMatchObject({
      dryRun: true,
      created: false,
      wouldCreate: ["EJECTED.md"],
      userFiles: ["Tiltfile"],
    });
    expect(existsSync(join(root, "EJECTED.md"))).toBe(false);
  }, 120_000);

  it("fails with a COMMAND_FAILED envelope when the generated Tilt files are missing", () => {
    const root = createTempProject({ projectJson: VALID_PROJECT_JSON });
    const result = json(["eject"], root);
    expect(result.status).toBe(1);
    const envelope = parseEnvelope(result.stdout);
    expect(envelope.data).toBeNull();
    expect(envelope.errors).toEqual([
      expect.objectContaining({
        code: "COMMAND_FAILED",
        message: expect.stringContaining("Generated Tilt files are not created yet"),
        suggestions: expect.arrayContaining(["flisk config regenerate"]),
      }),
    ]);
  }, 120_000);
});

describe("flisk stack --json", () => {
  const withUnassigned = () =>
    configured({ resources: { web: { appType: "backend", port: 4101 } } });

  it("--list reports the stacks and the resources without one", () => {
    const root = withUnassigned();
    const result = json(["stack", "--list"], root);
    expect(result.status).toBe(0);
    expectQuietStdout(result);
    expect(parseEnvelope(result.stdout).data).toEqual({
      stacks: [{ name: "api", resourceCount: 1 }],
      unassigned: [{ name: "web", configPath: join(root, "services", "web", "service.json") }],
      stack: null,
      assigned: [],
    });
  }, 120_000);

  it("assigns the named resources without asking and reports the project after the run", () => {
    const root = withUnassigned();
    const result = json(["stack", "api", "--resources", "web"], root);
    expect(result.status).toBe(0);
    const configPath = join(root, "services", "web", "service.json");
    expect(parseEnvelope(result.stdout).data).toEqual({
      stacks: [{ name: "api", resourceCount: 2 }],
      unassigned: [],
      stack: "api",
      assigned: [{ name: "web", configPath }],
    });
    expect(readJson(configPath).stack).toBe("api");
  }, 120_000);

  it("refuses a missing mode as a usage error before printing the screen", () => {
    const root = withUnassigned();
    const result = json(["stack", "api"], root);
    expect(result.status).toBe(2);
    // The screen is never drawn; stderr carries only the plain error message the JSON wrapper repeats.
    expect(result.stderr.trim()).toBe(
      "--json needs --list, <stack> --resources <name...>, or --remove --resources <name...>",
    );
    expect(parseEnvelope(result.stdout).errors).toEqual([
      expect.objectContaining({
        code: "USAGE",
        message:
          "--json needs --list, <stack> --resources <name...>, or --remove --resources <name...>",
      }),
    ]);
    expect(readJson(join(root, "services", "web", "service.json")).stack).toBeUndefined();
  }, 120_000);

  it("names a resource it cannot find", () => {
    const result = json(["stack", "api", "--resources", "nope"], withUnassigned());
    expect(result.status).toBe(1);
    expect(parseEnvelope(result.stdout).errors[0]?.message).toBe('Resource "nope" not found');
  }, 120_000);
});

describe("flisk resource --json", () => {
  it("scaffolds a backend without prompts and reports where it went", () => {
    const root = configured();
    const result = json(["resource", "orders-api", "--type", "backend", "--stack", "shop"], root);
    expect(result.status).toBe(0);
    expectQuietStdout(result);
    expect(result.stderr).toContain("Resource created successfully");
    const { data } = parseEnvelope(result.stdout);
    expect(data).toEqual({
      action: "created",
      name: "orders-api",
      type: "backend",
      stack: "shop",
      port: expect.any(Number),
      path: "services/shop/orders-api",
      framework: "hono",
      language: "bun",
      discovered: true,
    });
    expect(readJson(join(root, "services", "shop", "orders-api", "service.json")).port).toBe(
      data.port,
    );
  }, 120_000);

  it("reports registering a directory that already has a service.json", () => {
    const root = configured();
    const result = json(["resource", "gateway", "--stack", "api"], root);
    expect(result.status).toBe(0);
    expect(parseEnvelope(result.stdout).data).toMatchObject({
      action: "registered",
      name: "gateway",
      path: "services/api/gateway",
    });
  }, 120_000);

  it("needs a name, since it cannot ask for one", () => {
    const result = json(["resource"], configured());
    expect(result.status).toBe(1);
    expect(parseEnvelope(result.stdout).errors).toEqual([
      {
        code: "COMMAND_FAILED",
        message: "A resource name is required when using --json.",
        suggestions: ["Pass the name explicitly, for example: flisk resource api --json."],
      },
    ]);
  }, 120_000);

  it("reports a directory that exists without a service.json as DIRECTORY_EXISTS", () => {
    const root = configured();
    mkdirSync(join(root, "services", "shop", "taken"), { recursive: true });
    writeFileSync(join(root, "services", "shop", "taken", "README.md"), "x\n");
    const result = json(["resource", "taken", "--stack", "shop"], root);
    expect(result.status).toBe(1);
    expect(parseEnvelope(result.stdout).errors[0]).toMatchObject({
      code: "DIRECTORY_EXISTS",
      message: expect.stringContaining("Directory already exists"),
    });
  }, 120_000);

  it("prints the framework inventory with --frameworks", () => {
    const root = createTempDir();
    const frontend = parseEnvelope(
      json(["resource", "--type", "frontend", "--frameworks"], root).stdout,
    ).data;
    expect(frontend.type).toBe("frontend");
    expect(frontend.frameworks).toContainEqual(expect.objectContaining({ id: "react" }));
    const backend = parseEnvelope(
      json(["resource", "--type", "backend", "--frameworks"], root).stdout,
    ).data;
    expect(backend).toMatchObject({ type: "backend", language: "bun" });
    expect(backend.frameworks).toContainEqual(
      expect.objectContaining({ id: "hono", compatible: true }),
    );
  }, 120_000);
});

describe("flisk project --json", () => {
  it("creates a project with the defaults, then refreshes it on a second run", () => {
    const dir = createTempDir("flisk-json-project-");
    const created = json(["project", "--no-agent-skills"], dir);
    expect(created.status).toBe(0);
    expectQuietStdout(created);
    expect(parseEnvelope(created.stdout).data).toMatchObject({
      action: "created",
      projectRoot: dir,
      projectName: deriveProjectName(basename(dir), dir),
      generatedFiles: ["TILT_TECH_STACK.star", "TILT_RESOURCE_DEFAULTS.star", "spec.master"],
      env: { created: true, added: [] },
      agentSkills: [],
      runtime: { hasDockerCli: expect.any(Boolean), hasTiltCli: expect.any(Boolean) },
    });
    expect(existsSync(join(dir, ".flisk", "project.json"))).toBe(true);

    const refreshed = json(["project"], dir);
    expect(refreshed.status).toBe(0);
    expect(parseEnvelope(refreshed.stdout).data).toMatchObject({
      action: "regenerated",
      projectRoot: dir,
    });
  }, 240_000);

  it("--check exits 1 with PROJECT_INCOMPLETE and the missing files", () => {
    const root = createTempProject({ projectJson: VALID_PROJECT_JSON });
    const result = json(["project", "--check"], root);
    expect(result.status).toBe(1);
    expect(parseEnvelope(result.stdout)).toMatchObject({
      data: {
        action: "check",
        valid: false,
        hasProjectJson: true,
        missingFiles: ["TILT_TECH_STACK.star", "TILT_RESOURCE_DEFAULTS.star", "spec.master"],
      },
      errors: [{ code: "PROJECT_INCOMPLETE" }],
    });
  }, 120_000);

  it("refuses an unknown template before cloning anything", () => {
    const result = json(["project", "no-such-template"], createTempDir());
    expect(result.status).toBe(1);
    expect(parseEnvelope(result.stdout).errors[0]).toMatchObject({
      code: "COMMAND_FAILED",
      message: 'Unknown template: "no-such-template"',
    });
  }, 120_000);
});

describe("flisk config --json", () => {
  it("regenerate --dry-run reports each master file and runtime asset change and writes nothing", () => {
    const root = createTempProject({ projectJson: VALID_PROJECT_JSON });
    const result = json(["config", "regenerate", "--dry-run"], root);
    expect(result.status).toBe(0);
    const data = parseEnvelope(result.stdout).data;
    expect(data).toEqual({
      dryRun: true,
      hasChanges: true,
      staleServiceOutputs: [],
      changes: [
        { file: "TILT_TECH_STACK.star", status: "new", lineDiff: 0 },
        { file: "TILT_RESOURCE_DEFAULTS.star", status: "new", lineDiff: 0 },
        { file: "spec.master", status: "new", lineDiff: 0 },
      ],
      runtimeAssets: expect.arrayContaining([
        {
          file: "shared-platform-engineering/docker-templates/install-deps.sh",
          status: "new",
          lineDiff: 0,
        },
      ]),
    });
    expect(existsSync(join(root, ".flisk", ".flisk-out", "spec.master"))).toBe(false);
    expect(
      existsSync(join(root, "shared-platform-engineering", "docker-templates", "install-deps.sh")),
    ).toBe(false);
  }, 120_000);

  it("regenerate keeps a tracked docker-templates script unless --force is passed and reports it in --dry-run and --json (#354)", () => {
    const root = createTempProject({ projectJson: VALID_PROJECT_JSON });
    const git = (...args: string[]) => {
      const res = spawnSync("git", args, { cwd: root, encoding: "utf-8" });
      expect(res.status, `git ${args.join(" ")}: ${res.stderr}`).toBe(0);
      return res.stdout;
    };

    // Seed once, modify install-deps.sh to simulate an older starter clone, and commit it.
    expect(runFlisk(["config", "regenerate"], { cwd: root }).status).toBe(0);
    const installDeps = join(
      root,
      "shared-platform-engineering",
      "docker-templates",
      "install-deps.sh",
    );
    const olderScript = "#!/bin/sh\necho older starter copy\n";
    writeFileSync(installDeps, olderScript);
    git("init");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test User");
    git("add", "-f", "shared-platform-engineering/docker-templates/install-deps.sh");
    git("commit", "-m", "commit starter install-deps.sh");

    // Dry run (text) lists the kept tracked file and does not touch disk.
    const dryText = runFlisk(["config", "regenerate", "--dry-run"], { cwd: root });
    expect(dryText.status).toBe(0);
    expect(dryText.stdout).toContain(
      "kept shared-platform-engineering/docker-templates/install-deps.sh (differs from the engine copy; use --force to update)",
    );
    expect(readFileSync(installDeps, "utf-8")).toBe(olderScript);

    // Dry run (--json) reports status: "kept" and writes nothing.
    const dryJson = parseEnvelope(json(["config", "regenerate", "--dry-run"], root).stdout).data;
    expect(dryJson.runtimeAssets).toContainEqual(
      expect.objectContaining({
        file: "shared-platform-engineering/docker-templates/install-deps.sh",
        status: "kept",
      }),
    );

    // Real regenerate without --force leaves the tracked file untouched and reports it as kept.
    const regen = runFlisk(["config", "regenerate"], { cwd: root });
    expect(regen.status).toBe(0);
    expect(regen.stdout).toContain(
      "kept shared-platform-engineering/docker-templates/install-deps.sh (differs from the engine copy; use --force to update)",
    );
    expect(regen.stdout).not.toContain(
      "Copied: shared-platform-engineering/docker-templates → project root",
    );
    expect(readFileSync(installDeps, "utf-8")).toBe(olderScript);
    expect(
      git(
        "status",
        "--short",
        "--",
        "shared-platform-engineering/docker-templates/install-deps.sh",
      ),
    ).toBe("");

    // Dry run with --force lists it as UPDATED without modifying disk.
    const dryForce = runFlisk(["config", "regenerate", "--dry-run", "--force"], { cwd: root });
    expect(dryForce.status).toBe(0);
    expect(dryForce.stdout).toContain(
      "shared-platform-engineering/docker-templates/install-deps.sh",
    );
    expect(dryForce.stdout).toContain("Status: UPDATED");
    expect(readFileSync(installDeps, "utf-8")).toBe(olderScript);

    // Real regenerate with --force updates the tracked file and prints Updated.
    const forced = runFlisk(["config", "regenerate", "--force"], { cwd: root });
    expect(forced.status).toBe(0);
    expect(forced.stdout).toContain(
      "✓ Updated: shared-platform-engineering/docker-templates/install-deps.sh",
    );
    expect(readFileSync(installDeps, "utf-8")).not.toBe(olderScript);
  }, 120_000);

  it("regenerate writes the files, after which a dry run finds nothing to change", () => {
    const root = createTempProject({ projectJson: VALID_PROJECT_JSON });
    const written = json(["config", "regenerate"], root);
    expect(written.status).toBe(0);
    expectQuietStdout(written);
    expect(parseEnvelope(written.stdout).data).toMatchObject({ dryRun: false, hasChanges: true });
    expect(existsSync(join(root, ".flisk", ".flisk-out", "spec.master"))).toBe(true);

    const again = parseEnvelope(json(["config", "regenerate", "--dry-run"], root).stdout).data;
    expect(again.hasChanges).toBe(false);
    expect(again.changes.map((change: { status: string }) => change.status)).toEqual([
      "unchanged",
      "unchanged",
      "unchanged",
    ]);
  }, 120_000);

  it("migrate reports the files it moved to the current schema", () => {
    const root = createTempProject({
      projectJson: VALID_PROJECT_JSON,
      stacks: { api: { gateway: { appType: "backend", port: 4100 } } },
    });
    const result = json(["config", "migrate"], root);
    expect(result.status).toBe(0);
    expect(parseEnvelope(result.stdout).data).toEqual({
      dryRun: false,
      schemaVersion: 1,
      migrated: ["services/api/gateway/service.json"],
      warnings: [],
    });
    expect(readJson(join(root, "services", "api", "gateway", "service.json")).schemaVersion).toBe(
      1,
    );
  }, 120_000);

  it("migrate writes nothing and reports MIGRATE_FAILED when a file cannot be migrated", () => {
    const root = createTempProject({
      projectJson: VALID_PROJECT_JSON,
      stacks: {
        api: {
          gateway: { appType: "backend", port: 4100 },
          future: { appType: "backend", port: 4101, schemaVersion: 99 },
        },
      },
    });
    const gateway = join(root, "services", "api", "gateway", "service.json");
    const before = readFileSync(gateway, "utf-8");
    const result = json(["config", "migrate"], root);
    expect(result.status).toBe(1);
    const envelope = parseEnvelope(result.stdout);
    expect(envelope.data).toBeNull();
    expect(envelope.errors).toEqual([
      expect.objectContaining({
        code: "MIGRATE_FAILED",
        message: expect.stringContaining("cannot migrate unsupported version 99"),
      }),
    ]);
    expect(readFileSync(gateway, "utf-8")).toBe(before);
  }, 120_000);

  it("enable-infra and disable-infra report the new and the previous value", () => {
    const root = createTempProject({ projectJson: VALID_PROJECT_JSON });
    const enabled = json(["config", "enable-infra", "monitoring"], root);
    expect(enabled.status).toBe(0);
    expect(parseEnvelope(enabled.stdout).data).toEqual({
      service: "monitoring",
      enabled: true,
      wasEnabled: false,
    });
    expect(readJson(join(root, ".flisk", "project.json")).optional_infra.monitoring).toBe(true);

    const disabled = json(["config", "disable-infra", "monitoring"], root);
    expect(parseEnvelope(disabled.stdout).data).toEqual({
      service: "monitoring",
      enabled: false,
      wasEnabled: true,
    });
  }, 120_000);

  it("enable-infra refuses an unknown service with a suggestion", () => {
    const result = json(["config", "enable-infra", "bogus"], createTempProject({}));
    expect(result.status).toBe(1);
    expect(parseEnvelope(result.stdout).errors).toEqual([
      {
        code: "COMMAND_FAILED",
        message:
          "Invalid service. Must be one of: monitoring, elk, debezium, golden_image, verdaccio",
        suggestions: ["flisk config enable-infra monitoring"],
      },
    ]);
  }, 120_000);
});
