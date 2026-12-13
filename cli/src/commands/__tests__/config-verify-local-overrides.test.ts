// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { createTempProject, parseEnvelope, runFlisk } from "../../test-support/index.js";

function setupLocalProcessProject(): string {
  const projectRoot = createTempProject({
    projectJson: {
      version: "1.0",
      project: { name: "verify-local-overrides", version: "1.0.0" },
      phases: Object.fromEntries(
        ["pre_alpha", "alpha", "beta", "out_of_scope"].map((phase) => [
          phase,
          { name: phase, description: "", enabledStacks: [] },
        ]),
      ),
      optional_infra: {
        monitoring: false,
        elk: false,
        debezium: false,
        golden_image: false,
        verdaccio: false,
      },
      discovery: { paths: ["services/*/*"] },
    },
  });
  const serviceDir = path.join(projectRoot, "services", "main", "nat");
  fs.mkdirSync(serviceDir, { recursive: true });
  fs.writeFileSync(
    path.join(serviceDir, "service.json"),
    JSON.stringify({
      appName: "nat",
      appType: "backend",
      stack: "main",
      schemaVersion: 1,
      type: "backend",
      port: 4100,
      command: 'node -e "setTimeout(()=>{}, 60000)"',
      healthCheck: false,
    }),
  );
  expect(runFlisk(["config", "regenerate", "--json"], { cwd: projectRoot }).status).toBe(0);
  return projectRoot;
}

describe("flisk config verify with service.local.json", () => {
  it("fails in text mode and --json mode for an invalid service.local.json", () => {
    const projectRoot = setupLocalProcessProject();
    const serviceDir = path.join(projectRoot, "services", "main", "nat");
    fs.mkdirSync(serviceDir, { recursive: true });
    fs.writeFileSync(path.join(serviceDir, "service.local.json"), JSON.stringify({ port: "abc" }));

    const textResult = runFlisk(["config", "verify"], { cwd: projectRoot });
    expect(textResult.status).toBe(1);
    const textOutput = `${textResult.stdout}\n${textResult.stderr}`;
    expect(textOutput).toContain("service.local.json: port: expected a positive integer");
    expect(textOutput).not.toContain("All files are in sync!");

    const jsonResult = runFlisk(["config", "verify", "--json"], { cwd: projectRoot });
    expect(jsonResult.status).toBe(1);
    const envelope = parseEnvelope(jsonResult.stdout);
    expect(envelope.data?.valid).toBe(false);
    expect(envelope.data?.overrideErrors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("service.local.json: port: expected a positive integer"),
      ]),
    );
    expect(envelope.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "OVERRIDE_INVALID",
          message: expect.stringContaining("service.local.json: port: expected a positive integer"),
        }),
      ]),
    );
  }, 120_000);

  it("passes in text and --json mode for a valid service.local.json", () => {
    const projectRoot = setupLocalProcessProject();
    const serviceDir = path.join(projectRoot, "services", "main", "nat");
    fs.mkdirSync(serviceDir, { recursive: true });
    fs.writeFileSync(path.join(serviceDir, "service.local.json"), JSON.stringify({ port: 4200 }));

    const textResult = runFlisk(["config", "verify"], { cwd: projectRoot });
    expect(textResult.status).toBe(0);

    const jsonResult = runFlisk(["config", "verify", "--json"], { cwd: projectRoot });
    expect(jsonResult.status).toBe(0);
    const envelope = parseEnvelope(jsonResult.stdout);
    expect(envelope.data?.valid).toBe(true);
    expect(envelope.data?.overrideErrors).toEqual([]);
  }, 120_000);
});
