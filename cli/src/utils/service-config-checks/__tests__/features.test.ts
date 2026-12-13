// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { checkUnknownFeatures } from "../features.js";
import { tempProject } from "./helpers.js";

const project = tempProject("flisk-feature-checks-");
const { service } = project;

describe("checkUnknownFeatures (#602)", () => {
  it("fails on an unknown featuresEnabled entry, naming the file and the supported list", () => {
    service("api", { featuresEnabled: ["bogus"] });
    const result = checkUnknownFeatures(project.root);
    expect(result.didPass).toBe(false);
    expect(result.message).toContain('featuresEnabled "bogus": not a known feature');
    expect(result.message).toContain("services/app/api/service.json");
    expect(result.fix).toContain("prisma");
  });

  it("passes for supported features (including drizzle, which flisk resource writes) and for a manifest with none", () => {
    service("api", { featuresEnabled: ["prisma"] });
    service("db-api", { port: 4001, featuresEnabled: ["drizzle"] });
    service("web", {
      appType: "frontend",
      port: 3000,
      featuresEnabled: ["api-client", "env-config"],
    });
    service("worker", { port: 4002 });
    expect(checkUnknownFeatures(project.root).didPass).toBe(true);
  });

  it("reports every unknown entry, including a non-string one, and not the known ones beside them", () => {
    service("api", { featuresEnabled: ["prisma", "prsima", 42] });
    const result = checkUnknownFeatures(project.root);
    expect(result.didPass).toBe(false);
    expect(result.message).toContain("2 unknown features");
    expect(result.message).toContain('"prsima"');
    expect(result.message).toContain("42");
    expect(result.message).not.toContain('"prisma"');
  });
});
