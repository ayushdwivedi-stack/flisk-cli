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
      project: { name: "verify-dockerfile", version: "1.0.0" },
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

/** A bring-your-own service built from `dockerfile` (no command, which would make it a local process). */
function bringYourOwn(dockerfile: string): Record<string, unknown> {
  return { appType: "bring-your-own", type: "bring-your-own", command: undefined, dockerfile };
}

describe("flisk config verify with a custom dockerfile (#605)", () => {
  it("fails in text and --json mode when service.json names a Dockerfile that is not there", () => {
    const projectRoot = setupProject(bringYourOwn("./Missing.Dockerfile"));

    const textResult = runFlisk(["config", "verify"], { cwd: projectRoot });
    expect(textResult.status).toBe(1);
    const textOutput = `${textResult.stdout}\n${textResult.stderr}`;
    expect(textOutput).toContain("dockerfile: no such file in the service directory");
    expect(textOutput).not.toContain("All files are in sync!");

    const jsonResult = runFlisk(["config", "verify", "--json"], { cwd: projectRoot });
    expect(jsonResult.status).toBe(1);
    expect(parseEnvelope(jsonResult.stdout).data?.valid).toBe(false);
  }, 120_000);

  it("does not report the Dockerfile once it exists", () => {
    const projectRoot = setupProject(bringYourOwn("./Custom.Dockerfile"));
    fs.writeFileSync(
      path.join(projectRoot, "services", "main", "nat", "Custom.Dockerfile"),
      "FROM scratch\n",
    );
    const jsonResult = runFlisk(["config", "verify", "--json"], { cwd: projectRoot });
    expect(jsonResult.stdout).not.toContain("no such file in the service directory");
  }, 120_000);
});
