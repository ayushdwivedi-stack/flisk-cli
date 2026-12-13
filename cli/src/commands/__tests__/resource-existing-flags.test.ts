// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTempProject, parseEnvelope } from "../../test-support/index.js";
import { runCommandInProcess } from "../../test-support/run-in-process.js";
import { projectJsonFixture } from "../../test-support/temp-project.js";
import { clearDiscoveryCache } from "../../utils/discovery-context.js";

/**
 * Runs `flisk resource` in process against a fresh temp project. The command is imported per
 * run, because Commander keeps option values between parses of the same command instance.
 */
async function runResource(args: string[], projectRoot: string) {
  vi.resetModules();
  const { resourceCommand } = await import("../resource.js");
  clearDiscoveryCache();
  return runCommandInProcess(resourceCommand, args, projectRoot);
}

/** A temp project with one seeded service, so no scaffold runs before the re-registration. */
function projectWithService(
  stack: string,
  name: string,
  manifest: Record<string, unknown>,
): string {
  return createTempProject({
    projectJson: projectJsonFixture("test"),
    stacks: { [stack]: { [name]: manifest } },
  });
}

function readManifest(projectRoot: string, stack: string, name: string) {
  return readFileSync(join(projectRoot, "services", stack, name, "service.json"));
}

it("rejects unknown resource features before scaffolding", async () => {
  const root = createTempProject({ projectJson: projectJsonFixture("test") });
  const result = await runResource(["api", "--feature", "prsima", "--json"], root);
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).errors[0].message).toContain(
    'Unknown resource feature: "prsima"',
  );
  expect(existsSync(join(root, "services", "main", "api"))).toBe(false);
});

it.each([
  { args: ["--health-path", "/ready"], types: "bring-your-own or inference" },
  { args: ["--no-proxy"], types: "bring-your-own or inference" },
  { args: ["--image", "nginx"], types: "bring-your-own, inference, or an infrastructure preset" },
  { args: ["--dockerfile", "./Dockerfile"], types: "bring-your-own or inference" },
  { args: ["--base-path", "/x"], types: "frontend" },
  { args: ["--restart", "always"], types: "bring-your-own" },
])("refuses ignored backend flags $args before writing (#611)", async ({ args, types }) => {
  const root = createTempProject({ projectJson: projectJsonFixture("test") });
  const result = await runResource(["api", "--type", "backend", ...args, "--json"], root);
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).errors[0].message).toContain(
    `${args[0]} can only be used with --type ${types}`,
  );
  expect(existsSync(join(root, "services", "main", "api"))).toBe(false);
});

describe("re-running resource on an existing resource (#178)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("refuses a --framework that disagrees with the existing backend and writes nothing", async () => {
    const projectRoot = projectWithService("main", "api1", {
      appType: "backend",
      type: "backend",
      stack: "main",
      port: 4000,
    });
    const before = readManifest(projectRoot, "main", "api1");

    const result = await runResource(
      ["api1", "--type", "backend", "--framework", "express", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("api1 already exists with framework hono");
    expect(readManifest(projectRoot, "main", "api1").equals(before)).toBe(true);
  });

  it("accepts a --framework that matches the existing backend", async () => {
    const projectRoot = projectWithService("main", "api1", {
      appType: "backend",
      type: "backend",
      stack: "main",
      port: 4000,
    });

    const result = await runResource(
      ["api1", "--type", "backend", "--framework", "hono", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status, result.stdout).toBeUndefined();
    expect(JSON.parse(result.stdout).data.action).toBe("registered");
  });

  it("refuses a --language that disagrees with the existing backend and writes nothing", async () => {
    const projectRoot = projectWithService("main", "api1", {
      appType: "backend",
      type: "backend",
      stack: "main",
      port: 4000,
    });
    const before = readManifest(projectRoot, "main", "api1");

    const result = await runResource(
      ["api1", "--type", "backend", "--language", "python", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("api1 already exists with language bun");
    expect(readManifest(projectRoot, "main", "api1").equals(before)).toBe(true);
  });

  it("accepts a --language that matches the existing backend", async () => {
    const projectRoot = projectWithService("main", "api1", {
      appType: "backend",
      type: "backend",
      stack: "main",
      port: 4000,
    });

    const result = await runResource(
      ["api1", "--type", "backend", "--language", "bun", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status, result.stdout).toBeUndefined();
    expect(JSON.parse(result.stdout).data.action).toBe("registered");
  });

  it("refuses a --framework that disagrees with the existing frontend", async () => {
    const projectRoot = projectWithService("main", "web", {
      appType: "frontend",
      type: "frontend",
      stack: "main",
      port: 3000,
      framework: "react",
    });
    const before = readManifest(projectRoot, "main", "web");

    const result = await runResource(
      ["web", "--type", "frontend", "--framework", "next", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("web already exists with framework react");
    expect(readManifest(projectRoot, "main", "web").equals(before)).toBe(true);
  });

  it("still re-registers an existing resource unchanged with no flags", async () => {
    const projectRoot = projectWithService("main", "api1", {
      appType: "backend",
      type: "backend",
      stack: "main",
      port: 4000,
    });

    const result = await runResource(
      ["api1", "--type", "backend", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status, result.stdout).toBeUndefined();
    expect(JSON.parse(result.stdout).data.action).toBe("registered");
  });

  // The CLI regression this suite guards: a Python backend records no framework, so the
  // command's inferred default (Hono) must not be judged as a conflicting user choice.
  it("still re-registers an existing Python backend unchanged with no flags", async () => {
    const projectRoot = projectWithService("main", "api1", {
      appType: "backend",
      type: "backend",
      stack: "main",
      port: 4000,
      language: "python",
    });

    const result = await runResource(
      ["api1", "--type", "backend", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status, result.stdout).toBeUndefined();
    expect(JSON.parse(result.stdout).data.action).toBe("registered");
    const manifest = JSON.parse(readManifest(projectRoot, "main", "api1").toString("utf8"));
    expect(manifest).toMatchObject({ appType: "backend", language: "python" });
    expect(manifest.framework).toBeUndefined();
  });

  it("does not treat the resolved default framework as a conflict on an existing frontend", async () => {
    const projectRoot = projectWithService("main", "web", {
      appType: "frontend",
      type: "frontend",
      stack: "main",
      port: 3000,
      framework: "vue",
    });

    const result = await runResource(
      ["web", "--type", "frontend", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status, result.stdout).toBeUndefined();
    expect(JSON.parse(result.stdout).data.action).toBe("registered");
    const manifest = JSON.parse(readManifest(projectRoot, "main", "web").toString("utf8"));
    expect(manifest).toMatchObject({ appType: "frontend", framework: "vue" });
  });
});

describe("existing resource directory with a different appName (#553)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  function projectWithWebFrontend(extraManifest: Record<string, unknown> = {}): string {
    return createTempProject({
      projectJson: projectJsonFixture("test"),
      files: {
        "web/service.json": JSON.stringify(
          {
            appName: "d4-web",
            name: "d4-web",
            appType: "frontend",
            type: "frontend",
            stack: "main",
            port: 3000,
            command: "bun run dev",
            ...extraManifest,
          },
          null,
          2,
        ),
      },
    });
  }

  it.each([
    [
      "with --yes",
      ["pb", "--type", "frontend", "--local", "--path", "web", "--stack", "main", "--yes"],
    ],
    [
      "with --dry-run",
      [
        "pb",
        "--type",
        "frontend",
        "--local",
        "--path",
        "web",
        "--stack",
        "main",
        "--dry-run",
        "--yes",
      ],
    ],
    [
      "with --json",
      ["pb", "--type", "frontend", "--local", "--path", "web", "--stack", "main", "--json"],
    ],
  ])("refuses by default (%s) and names the existing resource", async (_label, args) => {
    const projectRoot = projectWithWebFrontend();
    const manifestPath = join(projectRoot, "web", "service.json");
    const before = readFileSync(manifestPath);

    const result = await runResource(args, projectRoot);

    expect(result.status).toBe(1);
    const output = args.includes("--json")
      ? parseEnvelope(result.stdout)
          .errors.map((e: { message: string }) => e.message)
          .join("\n")
      : `${result.stdout}${result.stderr}`;
    expect(output).toContain('Directory "web" already belongs to resource "d4-web"');
    if (!args.includes("--json")) {
      expect(output).toContain("--force");
    }
    expect(readFileSync(manifestPath).equals(before)).toBe(true);
  });

  it("refuses when an existing manifest only has legacy name differing from the requested name", async () => {
    const projectRoot = createTempProject({
      projectJson: projectJsonFixture("test"),
      files: {
        "web/service.json": JSON.stringify({
          name: "d4-web",
          appType: "frontend",
          stack: "main",
          port: 3000,
        }),
      },
    });
    const manifestPath = join(projectRoot, "web", "service.json");
    const before = readFileSync(manifestPath);

    const result = await runResource(
      ["pb", "--type", "frontend", "--path", "web", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status).toBe(1);
    expect(parseEnvelope(result.stdout).errors[0].message).toContain(
      'Directory "web" already belongs to resource "d4-web"',
    );
    expect(readFileSync(manifestPath).equals(before)).toBe(true);
  });

  it("states in --dry-run that the existing resource will be renamed/replaced when --force is passed", async () => {
    const projectRoot = projectWithWebFrontend();
    const manifestPath = join(projectRoot, "web", "service.json");
    const before = readFileSync(manifestPath);

    const textPreview = await runResource(
      [
        "pb",
        "--type",
        "frontend",
        "--local",
        "--path",
        "web",
        "--stack",
        "main",
        "--force",
        "--dry-run",
        "--yes",
      ],
      projectRoot,
    );
    expect(textPreview.status, textPreview.stderr).toBeUndefined();
    expect(textPreview.stdout).toContain("Rename: d4-web -> pb");
    expect(textPreview.stdout).toContain('existing resource "d4-web" will be replaced');
    expect(readFileSync(manifestPath).equals(before)).toBe(true);

    const jsonPreview = await runResource(
      [
        "pb",
        "--type",
        "frontend",
        "--local",
        "--path",
        "web",
        "--stack",
        "main",
        "--force",
        "--dry-run",
        "--json",
      ],
      projectRoot,
    );
    expect(jsonPreview.status, jsonPreview.stderr).toBeUndefined();
    const envelope = parseEnvelope(jsonPreview.stdout);
    expect(envelope.errors).toEqual([]);
    expect(envelope.data.dryRun).toBe(true);
    expect(envelope.data.resource).toMatchObject({
      action: "registered",
      name: "pb",
      renamedFrom: "d4-web",
    });
    expect(envelope.data.resource.warnings).toContain(
      'Existing resource "d4-web" at web will be renamed to "pb"',
    );
    expect(readFileSync(manifestPath).equals(before)).toBe(true);
  });

  it("performs a consistent rename of both appName and name when --force is passed", async () => {
    const projectRoot = projectWithWebFrontend();

    const result = await runResource(
      [
        "pb",
        "--type",
        "frontend",
        "--local",
        "--path",
        "web",
        "--stack",
        "main",
        "--force",
        "--yes",
        "--json",
      ],
      projectRoot,
    );

    expect(result.status, result.stdout).toBeUndefined();
    const envelope = parseEnvelope(result.stdout);
    expect(envelope.errors).toEqual([]);
    expect(envelope.data).toMatchObject({
      action: "registered",
      name: "pb",
      renamedFrom: "d4-web",
    });

    const manifest = JSON.parse(readFileSync(join(projectRoot, "web", "service.json"), "utf8"));
    expect(manifest.appName).toBe("pb");
    expect(manifest.name).toBe("pb");
    expect(manifest.port).toBe(3000);
    expect(manifest.command).toBe("bun run dev");

    vi.resetModules();
    const { discoverResourcesFromRoot } = await import("../../utils/services.js");
    clearDiscoveryCache();
    const names = discoverResourcesFromRoot(projectRoot).map((r) => r.name);
    expect(names).toEqual(["pb"]);
  });

  it("retargets a generated server-framework healthCheckPath on rename while keeping custom probes", async () => {
    const projectRoot = createTempProject({
      projectJson: projectJsonFixture("test"),
      files: {
        "web/service.json": JSON.stringify({
          appName: "web",
          name: "web",
          appType: "frontend",
          framework: "next",
          stack: "main",
          port: 3000,
          healthCheckPath: "/web/health",
        }),
        "site/service.json": JSON.stringify({
          appName: "site",
          name: "site",
          appType: "frontend",
          framework: "next",
          stack: "main",
          port: 3001,
          healthCheckPath: "/ping",
        }),
      },
    });

    const renamedWeb = await runResource(
      ["pb", "--type", "frontend", "--path", "web", "--stack", "main", "--force", "--yes"],
      projectRoot,
    );
    expect(renamedWeb.status, renamedWeb.stderr).toBeUndefined();
    expect(
      JSON.parse(readFileSync(join(projectRoot, "web", "service.json"), "utf8")).healthCheckPath,
    ).toBe("/pb/health");

    const renamedSite = await runResource(
      ["portal", "--type", "frontend", "--path", "site", "--stack", "main", "--force", "--yes"],
      projectRoot,
    );
    expect(renamedSite.status, renamedSite.stderr).toBeUndefined();
    expect(
      JSON.parse(readFileSync(join(projectRoot, "site", "service.json"), "utf8")).healthCheckPath,
    ).toBe("/ping");
  });

  it("reports action unchanged in --json when existing service.json is unchanged (#705)", async () => {
    const projectRoot = createTempProject({
      projectJson: projectJsonFixture("test"),
      files: {
        "api/service.json": JSON.stringify({
          appName: "api",
          name: "api",
          appType: "backend",
          stack: "main",
          port: 4001,
        }),
      },
    });
    await runResource(
      ["api", "--type", "backend", "--path", "api", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );
    const res = await runResource(
      ["api", "--type", "backend", "--path", "api", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );
    expect(res.status, res.stderr).toBeUndefined();
    const parsed = JSON.parse(res.stdout) as { data: { action: string } };
    expect(parsed.data.action).toBe("unchanged");
  });
});
