// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import type { DiscoveredResource } from "../../types/index.js";
import { catchAllBasePathWarning, checkDuplicateBasePaths } from "../doctor/checks/names.js";
import { duplicateFrontendRoutes, frontendRoute } from "../frontend-routes.js";

function frontend(name: string, config: Record<string, unknown> = {}): DiscoveredResource {
  return {
    name,
    path: `/project/services/${name}`,
    config: { appName: name, appType: "frontend", ...config },
  } as unknown as DiscoveredResource;
}

describe("frontend routes of local-process frontends (#272)", () => {
  it("gives a frontend with a command no shared route", () => {
    expect(frontendRoute(frontend("a", { command: "node a.js", basePath: "/" }))).toBeUndefined();
    expect(frontendRoute(frontend("b", { basePath: "/" }))).toBe("/");
  });

  it("does not count two local-process frontends on / as a duplicate", () => {
    const resources = [
      frontend("a", { command: "node a.js", basePath: "/", port: 3001 }),
      frontend("b", { command: "node b.js", basePath: "/", port: 3002 }),
    ];
    expect(duplicateFrontendRoutes(resources).size).toBe(0);
    expect(checkDuplicateBasePaths("/project", resources).didPass).toBe(true);
  });

  it("does not warn about a catch-all that only local-process frontends use", () => {
    const resources = [
      frontend("a", { command: "node a.js", basePath: "/" }),
      frontend("b", { basePath: "/shop" }),
    ];
    expect(catchAllBasePathWarning(resources)).toBeUndefined();
  });
});
