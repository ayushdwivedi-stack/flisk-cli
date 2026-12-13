// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import type { Command } from "commander";
import { describe, expect, it } from "vitest";
import { FliskError } from "../../utils/errors.js";
import {
  formatCreatableResourceTypes,
  formatFilterableResourceTypes,
  resourceTypeValues,
} from "../../utils/resource-type-list.js";
import { parseResourceType, resourceCommand } from "../resource.js";
import { resourcesCommand } from "../resources.js";

function helpOf(command: Command): string {
  let help = "";
  command.configureOutput({ writeOut: (text) => (help += text) });
  command.outputHelp();
  // Commander wraps long option descriptions, so compare on normalized whitespace.
  return help.replace(/\s+/g, " ");
}

describe("resource type lists across commands (#581)", () => {
  it("labels the filter-only types in flisk resources --help", () => {
    const help = helpOf(resourcesCommand);

    expect(help).toContain("library (filter only)");
    expect(help).toContain("migrator (filter only)");
  });

  it("documents the byo alias consistently in both help screens", () => {
    expect(helpOf(resourcesCommand)).toContain("byo (alias for bring-your-own)");
    expect(helpOf(resourceCommand)).toContain("byo (alias for bring-your-own)");
  });

  it("keeps filter-only types out of the creation list and points at filtering", () => {
    const help = helpOf(resourceCommand);

    expect(help).toContain("sdk (register an existing package with a service.json)");
    expect(help).toMatch(/filter-only types[^:]*: library, migrator/i);
  });

  it("points a filter-only type at the filter command instead of reporting it unknown", () => {
    let error: unknown;
    try {
      parseResourceType("library");
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(FliskError);
    const fliskError = error as FliskError;
    expect(fliskError.message).not.toContain("Unknown resource type");
    expect(fliskError.message).toContain("filter-only");
    expect(fliskError.suggestions.join("\n")).toContain("flisk resources --type library");
  });

  it("derives both commands' lists from one vocabulary", () => {
    const creatable = resourceTypeValues("create");
    const filterable = resourceTypeValues("filter");

    expect(creatable.every((type) => filterable.includes(type))).toBe(true);
    expect(filterable.filter((type) => !creatable.includes(type))).toEqual(["library", "migrator"]);
    expect(helpOf(resourceCommand)).toContain(formatCreatableResourceTypes());
    expect(helpOf(resourcesCommand)).toContain(formatFilterableResourceTypes());
  });
});
