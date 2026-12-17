// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import type { DiscoveredResource } from "../../../types/index.js";
import { checkUnresolvedPlaceholders } from "../placeholders.js";

function makeResource(name: string, config: Record<string, unknown>): DiscoveredResource {
  return {
    name,
    path: `/tmp/project/services/${name}`,
    configPath: `/tmp/project/services/${name}/service.json`,
    config: config as DiscoveredResource["config"],
  };
}

describe("checkUnresolvedPlaceholders", () => {
  it("passes when manifests contain no ${VAR} placeholders", () => {
    const result = checkUnresolvedPlaceholders("/tmp/project", [
      makeResource("api", { name: "api", image: "nginx:1.27", env: { DB: "db" } }),
    ]);
    expect(result.didPass).toBe(true);
  });

  it("fails when a manifest contains ${VAR} or ${VAR:-default} placeholders", () => {
    const result = checkUnresolvedPlaceholders("/tmp/project", [
      makeResource("api", {
        name: "api",
        image: "nginx:${TAG:-latest}",
        env: { DB: "${DB_HOST}" },
      }),
    ]);
    expect(result.didPass).toBe(false);
    expect(result.message).toContain("${TAG:-latest}");
    expect(result.message).toContain("${DB_HOST}");
  });
});
