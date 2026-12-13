// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import type { Command, Option } from "commander";
import { expect, it } from "vitest";
import { buildProgram } from "../../boot/program.js";
import { createProgram } from "../../program.js";

function collectCommands(root: Command): Command[] {
  return [root, ...root.commands.flatMap((sub) => collectCommands(sub))];
}

function commandPath(command: Command): string {
  const names: string[] = [];
  for (let current: Command | null = command; current; current = current.parent) {
    names.unshift(current.name());
  }
  return names.join(" ");
}

// Mirrors Commander's Help.optionDescription: a "(default: ...)" suffix is printed
// when the option takes a value, or is a boolean option with a boolean default.
function helpShowsDefault(option: Option): boolean {
  if (option.defaultValue === undefined) {
    return false;
  }
  return (
    option.required ||
    option.optional ||
    (option.isBoolean() && typeof option.defaultValue === "boolean")
  );
}

it("no option description repeats the '(default' that help output appends", () => {
  const offenders: string[] = [];
  for (const command of collectCommands(createProgram())) {
    for (const option of command.options) {
      if (helpShowsDefault(option) && /\(default/i.test(option.description)) {
        offenders.push(`${commandPath(command)} ${option.flags}`);
      }
    }
  }
  expect(offenders).toEqual([]);
});

it.each([createProgram, buildProgram])(
  "uses consistent help descriptions across the command tree",
  (build) => {
    const program = build();
    for (const command of collectCommands(program)) {
      const help = command.helpInformation();
      expect(help, commandPath(command)).not.toContain("display help for command");
      expect(help, commandPath(command)).not.toContain("Show colorful help");
      for (const line of help.split("\n")) {
        if (/^\s+-h, --help\s/.test(line)) expect(line.trim()).toMatch(/--help\s+Show help$/);
        if (/^\s+help \[command\]\s/.test(line))
          expect(line.trim()).toMatch(/\[command\]\s+Show help for a command$/);
      }
    }
    expect(program.helpInformation()).toMatch(/-v, --version\s+Show the version number/);
  },
);

it.each([
  "stacks",
  "resources",
  "status",
  "logs",
  "networks",
  "doctor",
  "up",
  "down",
  "open",
  "run",
  "resource",
  "projects",
  "eject",
  "agent",
  "repos",
  "tool",
  "distribute",
])("%s exposes --project <path> with shared wording", (name) => {
  const command = createProgram().commands.find((entry) => entry.name() === name);
  expect(command, `missing command ${name}`).toBeDefined();
  const opt = command?.options.find((entry) => entry.long === "--project");
  expect(opt, `${name} missing --project`).toBeDefined();
  expect(opt?.description).toContain("Use the Flisk project in this folder");
});

it("no command prints a quoted numeric default in help output", () => {
  const offenders: string[] = [];
  for (const command of collectCommands(createProgram())) {
    const help = command.helpInformation();
    const match = help.match(/\(default:\s*"\d+"\)/);
    if (match) offenders.push(`${commandPath(command)}: ${match[0]}`);
  }
  expect(offenders).toEqual([]);
});

it("every --stack option uses -s, --stack <stack> (#725)", () => {
  const offenders: string[] = [];
  for (const command of collectCommands(createProgram())) {
    for (const option of command.options) {
      if (option.long === "--stack" && option.flags !== "-s, --stack <stack>") {
        offenders.push(`${commandPath(command)}: ${option.flags}`);
      }
    }
  }
  expect(offenders).toEqual([]);
});
