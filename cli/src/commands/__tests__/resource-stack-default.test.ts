// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCommandInProcess } from "../../test-support/run-in-process.js";
import { createTempProject } from "../../test-support/temp-project.js";
import { clearDiscoveryCache } from "../../utils/discovery-context.js";

// Runs the source command, not the committed dist bundle, so the test cannot pass on a stale build.
async function runResource(root: string, args: string[]) {
  vi.resetModules();
  const { resourceCommand } = await import("../resource.js");
  clearDiscoveryCache();
  const result = await runCommandInProcess(resourceCommand, args, root);
  clearDiscoveryCache();
  return result;
}

function twoStackProject(): string {
  return createTempProject({
    projectJson: {
      version: "1.0.0",
      project: { name: "shop", version: "1.0.0" },
      discovery: { paths: ["services/**"] },
    },
    stacks: {
      main: { web: { appType: "frontend", command: "npm run dev", port: 3000 } },
      shop: { api: { appType: "backend", command: "node server.js", port: 4000 } },
    },
  });
}

describe("resource --stack default (#805)", () => {
  const originalIsTTY = process.stdin.isTTY;

  beforeEach(() => {
    // The stack prompt and the #5349 no-terminal guard both depend on stdin, so pin it to a non-terminal.
    Object.defineProperty(process.stdin, "isTTY", { value: undefined, configurable: true });
  });

  afterEach(() => {
    Object.defineProperty(process.stdin, "isTTY", { value: originalIsTTY, configurable: true });
  });

  it("creates the resource in stack default when --stack default is typed, even with several stacks", async () => {
    const root = twoStackProject();
    const result = await runResource(root, [
      "d3",
      "--type",
      "backend",
      "--stack",
      "default",
      "--yes",
    ]);
    expect(result.status ?? 0, result.stdout + result.stderr).toBe(0);
    const manifest = JSON.parse(
      readFileSync(join(root, "services", "default", "d3", "service.json"), "utf8"),
    );
    expect(manifest.stack).toBe("default");
  });

  it("creates in stack default without a terminal and without --yes, with no stack prompt (#5349)", async () => {
    const root = twoStackProject();
    const result = await runResource(root, ["d4", "--type", "backend", "--stack", "default"]);
    expect(result.status ?? 0, result.stdout + result.stderr).toBe(0);
    const manifest = JSON.parse(
      readFileSync(join(root, "services", "default", "d4", "service.json"), "utf8"),
    );
    expect(manifest.stack).toBe("default");
  });

  it("keeps the omitted-flag path: with --yes and several stacks it still asks for --stack", async () => {
    const root = twoStackProject();
    const result = await runResource(root, ["d5", "--type", "backend", "--yes"]);
    expect(result.status ?? 0, result.stdout + result.stderr).not.toBe(0);
    expect(result.stdout + result.stderr).toContain("Multiple stacks exist");
  });

  it("keeps the omitted-flag path: without --yes and without a terminal it refuses rather than prompting", async () => {
    const root = twoStackProject();
    const result = await runResource(root, ["d6", "--type", "backend"]);
    expect(result.status ?? 0, result.stdout + result.stderr).not.toBe(0);
    expect(result.stdout + result.stderr).toContain("needs --yes or a terminal");
  });
});
