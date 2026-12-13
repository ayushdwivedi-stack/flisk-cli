// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// The broken-project fixture (#1386), the part that needs no Docker or Tilt. Scenarios 3 (unhealthy service) and 4
// (interrupted up) need a running stack, so they live in tests/e2e/journeys/broken-project.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTempProject,
  installFakeContainerTools,
  runFlisk,
} from "../../test-support/index.js";

// `flisk up` stops at the missing-Docker preflight before it reads service.json; stub the tools so the test reaches the check it names.
let restoreTools = () => {};
beforeAll(() => {
  restoreTools = installFakeContainerTools();
});
afterAll(() => restoreTools());

interface DoctorCheck {
  name: string;
  didPass: boolean;
  message: string;
  fix?: string;
}

describe("broken project: bad service.json", () => {
  it("reports skipped manifests and exits 1 from resources, status and up", () => {
    const root = createTempProject({
      resources: {
        "app/web": { appType: "frontend", stack: "app", command: "node server.js", port: 3000 },
      },
      files: {
        "services/app/web/server.js": "",
        "services/app/broken/service.json": '{"appName":"broken",',
      },
    });
    const commands = [["resources"], ["status"], ["up", "--dry-run"]];
    const warnings = [];
    for (const args of commands) {
      const text = runFlisk(args, { cwd: root });
      expect(text.status, args.join(" ")).toBe(1);
      const warning = text.stderr.split(/\r?\n/).find((line) => line.includes("skipped "));
      expect(warning?.replaceAll("\\", "/")).toContain("services/app/broken/service.json");
      warnings.push(warning);

      const json = runFlisk([...args, "--json"], { cwd: root });
      expect(json.status, args.join(" ")).toBe(1);
      expect(JSON.parse(json.stdout).data.skipped).toEqual([
        {
          file: "services/app/broken/service.json",
          reason: expect.stringMatching(/^invalid JSON/),
        },
      ]);
    }
    expect(new Set(warnings).size).toBe(1);
  });

  it("refuses flisk up before startup and leaves no generated stack behind", () => {
    // A truncated service.json, next to a valid one: the whole run must stop before anything is generated.
    const root = createTempProject({
      projectJson: {},
      resources: {
        "app/api": { appType: "backend", stack: "app", schemaVersion: 1, port: 3000 },
      },
      files: {
        "services/app/broken/service.json": '{"appName":"broken","appType":"backend","stack":"app"',
      },
    });

    const result = runFlisk(["up"], { cwd: root, timeout: 60_000 });

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /Invalid service\.json at .*services\/app\/broken\/service\.json/,
    );
    expect(result.stderr).toMatch(/invalid JSON/);
    // Nothing was generated and no Tilt was started for the project.
    expect(existsSync(join(root, ".flisk", ".flisk-out"))).toBe(false);
  });

  // The issue's repro: a local-process project where `api` is broken and `web` is the only service discovery returns.
  it("doctor fails a check for the file and lists it in data.skipped (#5143)", () => {
    const root = createTempProject({
      projectJson: {},
      resources: {
        "app/web": { appType: "frontend", stack: "app", command: "node server.js", port: 3000 },
      },
      files: {
        "services/app/web/server.js": "",
        "services/app/api/service.json": '{ "appName": "api", ',
      },
    });

    const result = runFlisk(["doctor", "--json", "--no-ping"], { cwd: root, timeout: 120_000 });
    const report = JSON.parse(result.stdout) as {
      data: {
        ready: boolean;
        checks: DoctorCheck[];
        skipped?: { file: string; reason: string }[];
      };
    };

    expect(result.status).toBe(1);
    expect(report.data.ready).toBe(false);
    // The same `skipped` envelope `status --json` carries (#3877).
    expect(report.data.skipped).toEqual([
      {
        file: "services/app/api/service.json",
        reason: expect.stringMatching(/^invalid JSON/),
      },
    ]);
    const check = report.data.checks.find((c) => c.name === "Valid service.json files");
    expect(check?.didPass).toBe(false);
    expect(check?.message).toContain("services/app/api/service.json");
    expect(check?.message).toContain("invalid JSON");
    // The human warning stays on stderr, as before.
    expect(result.stderr).toContain("skipped ");
    expect(result.stderr).toContain("services/app/api/service.json");
  }, 150_000);
});

describe("broken project: missing dependency", () => {
  it("doctor names the unknown dependsOn target and how to fix it", () => {
    const root = createTempProject({
      projectJson: {},
      resources: {
        "app/api": {
          appType: "backend",
          stack: "app",
          schemaVersion: 1,
          port: 3000,
          dependsOn: ["ghost-service"],
        },
      },
    });

    // `flisk doctor` exits non-zero here (the environment checks are not what this test is about), so read the JSON, not the status.
    const result = runFlisk(["doctor", "--json"], { cwd: root, timeout: 120_000 });
    const report = JSON.parse(result.stdout) as {
      data: { checks: DoctorCheck[] };
    };
    const check = report.data.checks.find((c) => c.message.includes("unknown dependsOn name"));

    expect(check).toBeDefined();
    expect(check?.didPass).toBe(false);
    // The missing requirement is named, with the service that asks for it ...
    expect(check?.message).toContain('"ghost-service"');
    expect(check?.message).toContain("(from api)");
    // ... and the fix says what to change.
    expect(check?.fix).toMatch(/"postgres", "database-management" or a database resource's name/);
    expect(check?.fix).toMatch(/fix the name to match an existing service/);
  }, 150_000);
});
