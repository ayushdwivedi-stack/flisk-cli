// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { createTempProject, parseEnvelope, runFlisk } from "../../test-support/index.js";

function setupProject(serviceFields: Record<string, unknown>): string {
  const projectRoot = createTempProject({
    projectJson: {
      version: "1.0",
      project: { name: "verify-features", version: "1.0.0" },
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
      ...serviceFields,
    }),
  );
  expect(runFlisk(["config", "regenerate", "--json"], { cwd: projectRoot }).status).toBe(0);
  return projectRoot;
}

describe("flisk config verify with featuresEnabled (#602)", () => {
  it("fails in text and --json mode on a feature the CLI does not know", () => {
    const projectRoot = setupProject({ featuresEnabled: ["bogus"] });

    const textResult = runFlisk(["config", "verify"], { cwd: projectRoot });
    expect(textResult.status).toBe(1);
    const textOutput = `${textResult.stdout}\n${textResult.stderr}`;
    expect(textOutput).toContain('featuresEnabled "bogus": not a known feature');
    expect(textOutput).not.toContain("All files are in sync!");

    const jsonResult = runFlisk(["config", "verify", "--json"], { cwd: projectRoot });
    expect(jsonResult.status).toBe(1);
    expect(parseEnvelope(jsonResult.stdout).data?.valid).toBe(false);
  }, 120_000);

  it("passes for a supported feature", () => {
    const projectRoot = setupProject({ featuresEnabled: ["prisma"] });
    const jsonResult = runFlisk(["config", "verify", "--json"], { cwd: projectRoot });
    const envelope = parseEnvelope(jsonResult.stdout);
    expect(JSON.stringify(envelope.errors ?? [])).not.toContain("not a known feature");
    expect(JSON.stringify(envelope.data ?? {})).not.toContain("not a known feature");
  }, 120_000);
});
