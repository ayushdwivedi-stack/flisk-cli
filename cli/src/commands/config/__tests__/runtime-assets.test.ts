// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  planProjectRuntimeAssets,
  syncProjectRuntimeAssets,
} from "../../../generator/template-engine.js";
import { createTempProject } from "../../../test-support/index.js";
import { configProjectJson } from "./helpers.js";

function initGitWithCommittedInstallDeps(root: string, content: string): string {
  const target = path.join(
    root,
    "shared-platform-engineering",
    "docker-templates",
    "install-deps.sh",
  );
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
  for (const args of [
    ["init"],
    ["config", "user.email", "test@example.com"],
    ["config", "user.name", "Test User"],
    ["add", "shared-platform-engineering/docker-templates/install-deps.sh"],
    ["commit", "-m", "commit starter install-deps.sh"],
  ]) {
    const res = spawnSync("git", args, { cwd: root, encoding: "utf-8" });
    expect(res.status, `git ${args.join(" ")}: ${res.stderr}`).toBe(0);
  }
  return target;
}

describe("config regenerate runtime asset planning and sync (#354)", () => {
  it("plans a differing tracked install-deps.sh as kept by default and updated with --force", () => {
    const root = createTempProject({ projectJson: configProjectJson("runtime-plan") });
    const olderScript = "#!/bin/sh\necho starter copy\n";
    initGitWithCommittedInstallDeps(root, olderScript);

    const defaultPlan = planProjectRuntimeAssets(root);
    expect(defaultPlan).toContainEqual(
      expect.objectContaining({
        file: "shared-platform-engineering/docker-templates/install-deps.sh",
        status: "kept",
      }),
    );

    const forcedPlan = planProjectRuntimeAssets(root, { force: true });
    expect(forcedPlan).toContainEqual(
      expect.objectContaining({
        file: "shared-platform-engineering/docker-templates/install-deps.sh",
        status: "updated",
      }),
    );
  });

  it("preserves a differing tracked script on sync and updates it when force is true", () => {
    const root = createTempProject({ projectJson: configProjectJson("runtime-sync") });
    const olderScript = "#!/bin/sh\necho starter copy\n";
    const target = initGitWithCommittedInstallDeps(root, olderScript);

    const keptResult = syncProjectRuntimeAssets(root);
    expect(keptResult.changes).toContainEqual(
      expect.objectContaining({
        file: "shared-platform-engineering/docker-templates/install-deps.sh",
        status: "kept",
      }),
    );
    expect(fs.readFileSync(target, "utf-8")).toBe(olderScript);

    const updatedResult = syncProjectRuntimeAssets(root, { force: true });
    expect(updatedResult.changes).toContainEqual(
      expect.objectContaining({
        file: "shared-platform-engineering/docker-templates/install-deps.sh",
        status: "updated",
      }),
    );
    expect(fs.readFileSync(target, "utf-8")).not.toBe(olderScript);
  });
});
