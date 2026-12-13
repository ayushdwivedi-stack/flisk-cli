// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { createFliskTools, resourceCreateArgs } from "../../tools.js";

describe("resource_create bring-your-own arguments (#605)", () => {
  it("forwards image the way flisk resource --image takes it", () => {
    expect(
      resourceCreateArgs.build({ name: "byo1", type: "bring-your-own", image: "nginx" }),
    ).toEqual(["resource", "byo1", "--type=bring-your-own", "--image=nginx", "--json"]);
    // A full reference keeps its registry, path, tag and digest.
    expect(
      resourceCreateArgs.build({
        name: "byo1",
        type: "bring-your-own",
        image: "ghcr.io/org/app:1.2",
      }),
    ).toContain("--image=ghcr.io/org/app:1.2");
    expect(
      resourceCreateArgs.build({ name: "byo1", type: "bring-your-own", image: "nginx@sha256:abc" }),
    ).toContain("--image=nginx@sha256:abc");
  });

  it("forwards dockerfile, healthPath and basePath", () => {
    expect(
      resourceCreateArgs.build({
        name: "byo2",
        type: "bring-your-own",
        dockerfile: "./docker/Dockerfile.dev",
        healthPath: "/healthz",
      }),
    ).toEqual([
      "resource",
      "byo2",
      "--type=bring-your-own",
      "--dockerfile=./docker/Dockerfile.dev",
      "--health-path=/healthz",
      "--json",
    ]);
    expect(
      resourceCreateArgs.build({ name: "shop", type: "frontend", basePath: "/storefront" }),
    ).toContain("--base-path=/storefront");
  });

  it.each([
    [{ name: "byo1", image: "" }, "image must be a Docker image reference"],
    [{ name: "byo1", image: "--force" }, "image must be a Docker image reference"],
    [{ name: "byo1", image: "nginx latest" }, "image must be a Docker image reference"],
    [{ name: "byo1", image: 7 }, "image must be a Docker image reference"],
    [{ name: "byo1", dockerfile: "-x" }, "dockerfile must be a non-empty path"],
    [{ name: "byo1", healthPath: "" }, "healthPath must be a non-empty path"],
  ])("rejects %j before running", (args, message) => {
    expect(() => resourceCreateArgs.build(args)).toThrow(message);
  });

  it("advertises the new arguments in the tool's input schema", () => {
    const tool = createFliskTools().find((entry) => entry.name === "resource_create");
    if (!tool) throw new Error("resource_create is not in the tool list");
    const properties = Object.keys(
      (tool.inputSchema as { properties?: Record<string, unknown> }).properties ?? {},
    );
    expect(properties).toEqual(
      expect.arrayContaining(["image", "dockerfile", "healthPath", "basePath"]),
    );
  });
});
