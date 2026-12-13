// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { expect, it } from "vitest";
import { reposCommand } from "../repos.js";

it("shows text and JSON examples in repos list help", () => {
  let help = "";
  const list = reposCommand.commands.find((command) => command.name() === "list");
  expect(list).toBeDefined();
  list?.configureOutput({ writeOut: (text) => (help += text) });
  list?.outputHelp();
  expect(help).toMatch(/^Examples:$/m);
  expect(help).toMatch(/^ {2}flisk repos list$/m);
  expect(help).toContain("flisk repos list --json");
});

it("shows configuration and examples in repos clone help", () => {
  let help = "";
  const clone = reposCommand.commands.find((command) => command.name() === "clone");
  expect(clone).toBeDefined();
  clone?.configureOutput({ writeOut: (text) => (help += text) });
  clone?.outputHelp();
  expect(help).toContain("url, dir");
  expect(help).toContain("optional branch");
  expect(help).toContain("[dir...]");
  expect(help).toContain("Examples:");
  expect(help).toContain("flisk repos clone services/orders");
  expect(help).toContain("flisk repos clone --dry-run");
  expect(help).toContain("flisk repos clone --json");
  expect(help).toContain("https://github.com/flisk-sh/flisk-cli/blob/main/docs/layout.md");
});
