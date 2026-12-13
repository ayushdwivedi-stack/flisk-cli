// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { expect, it } from "vitest";
import { statusCommand } from "../status.js";

it("shows examples in status help", () => {
  let help = "";
  statusCommand.configureOutput({ writeOut: (text) => (help += text) });
  statusCommand.outputHelp();
  expect(help).toContain("Examples:");
  expect(help).toContain("flisk status");
});

it("prints the --stacks default once in status help", () => {
  let help = "";
  statusCommand.configureOutput({ writeOut: (text) => (help += text) });
  statusCommand.outputHelp();
  const stacksLine = help.split("\n").find((line) => line.includes("--stacks"));
  expect(stacksLine).toBeDefined();
  expect(stacksLine).toContain("Show stack information");
  expect(stacksLine).toContain("(default: true)");
  expect(stacksLine?.match(/\(default/g)).toHaveLength(1);
  expect(help).toContain("--no-stacks");
});

it("no longer advertises a --resources flag that changed nothing (#577)", () => {
  // `status` already reports every discovered resource, so the flag was removed
  // instead of given a second listing to maintain.
  expect(statusCommand.options.some((option) => option.long === "--resources")).toBe(false);

  let help = "";
  statusCommand.configureOutput({ writeOut: (text) => (help += text) });
  statusCommand.outputHelp();
  expect(help).not.toContain("--resources");
  expect(help).not.toContain("flisk status --resources");
});
