// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { createServiceJson, parseResourceType, resourceCommand } from "../../commands/resource.js";
import { createTempProject, runCommandInProcess } from "../../test-support/index.js";
import { CREATABLE_RESOURCE_TYPES } from "../../types/index.js";

describe("resource module contract", () => {
  it("publishes the creation and parsing entry points", () => {
    expect(typeof createServiceJson).toBe("function");
    expect(typeof parseResourceType).toBe("function");
    expect(CREATABLE_RESOURCE_TYPES.length).toBeGreaterThan(0);
  });

  it("gates --feature prisma to Bun backends like drizzle (#622)", async () => {
    const root = createTempProject();
    for (const args of [
      ["py", "--type", "backend", "--language", "python", "--feature", "prisma", "--dry-run"],
      ["fe", "--type", "frontend", "--feature", "prisma", "--dry-run"],
      ["wk", "--type", "worker", "--feature", "prisma", "--dry-run"],
      ["db", "--type", "database", "--feature", "prisma", "--dry-run"],
    ]) {
      const res = await runCommandInProcess(resourceCommand, args, root);
      expect(res.status).toBe(1);
    }
    const bunOk = await runCommandInProcess(
      resourceCommand,
      ["api", "--type", "backend", "--feature", "prisma", "--dry-run"],
      root,
    );
    expect(bunOk.status ?? 0).toBe(0);
    expect(bunOk.stdout).toContain("prisma.config.ts");
  });

  it("splits comma-separated --feature values like space-separated and repeated forms (#623)", async () => {
    const root = createTempProject();
    const comma = await runCommandInProcess(
      resourceCommand,
      ["one", "--type", "backend", "--feature", "prisma,drizzle", "--dry-run"],
      root,
    );
    const spaced = await runCommandInProcess(
      resourceCommand,
      ["two", "--type", "backend", "--feature", "prisma", "drizzle", "--dry-run"],
      root,
    );
    const repeated = await runCommandInProcess(
      resourceCommand,
      ["three", "--type", "backend", "--feature", "prisma", "--feature", "drizzle", "--dry-run"],
      root,
    );
    for (const res of [comma, spaced, repeated]) {
      expect(res.status ?? 0).toBe(0);
      expect(res.stdout).toContain("prisma.config.ts");
      expect(res.stdout).toContain("drizzle.config.ts");
    }
    const bad = await runCommandInProcess(
      resourceCommand,
      ["four", "--type", "backend", "--feature", "prisma,bogus", "--dry-run"],
      root,
    );
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain("bogus");
  });
});
