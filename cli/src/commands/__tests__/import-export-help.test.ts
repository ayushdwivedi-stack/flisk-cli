// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import type { Command } from "commander";
import { afterEach, describe, expect, it, vi } from "vitest";
import pkg from "../../../package.json" with { type: "json" };
import { createProgram } from "../../program.js";

function subcommand(path: string[]): Command {
  let current: Command = createProgram();
  for (const name of path) {
    const next = current.commands.find((c) => c.name() === name);
    if (!next) throw new Error(`no command ${path.join(" ")}`);
    current = next;
  }
  return current;
}

function helpOf(path: string[]): string {
  return subcommand(path).helpInformation();
}

describe("flisk import and flisk export help (#183)", () => {
  it("shows examples for Compose and Tiltfile imports", () => {
    let help = "";
    subcommand(["import"])
      .configureOutput({
        writeOut: (text) => {
          help += text;
        },
      })
      .outputHelp();
    expect(help).toMatch(/^Examples:$/m);
    expect(help).toContain("flisk import --dry-run");
    expect(help).toContain("flisk import ./my-app --yes");
    expect(help).toContain("flisk import tiltfile --dry-run");
  });

  it.each([
    [["import"], "Usage: flisk import "],
    [["import", "compose"], "Usage: flisk import compose "],
    [["import", "tiltfile"], "Usage: flisk import tiltfile "],
    [["export"], "Usage: flisk export "],
  ])("%j names the flisk command in its usage line", (path, usage) => {
    const help = helpOf(path);
    expect(help).toContain(usage);
    expect(help).not.toContain("flisk-import [");
    expect(help).not.toContain("flisk-export [");
  });

  it.each([[["import"]], [["import", "compose"]], [["import", "tiltfile"]]])(
    "%j lists --json",
    (path) => {
      expect(helpOf(path)).toContain("--json");
    },
  );

  it("export names every file the root help names, including docker-compose.yml", () => {
    const help = helpOf(["export"]);
    expect(help).toContain("render.yaml");
    expect(help).toContain("wrangler.toml");
    expect(help).toContain("docker-compose.yml");
    expect(help).toMatch(/Sevalla\s+Terraform/);
  });

  it("shows an example for each export format", () => {
    let help = "";
    const command = subcommand(["export"]);
    command.configureOutput({
      writeOut: (text) => {
        help += text;
      },
    });
    command.outputHelp();
    expect(help).toContain("Examples:");
    expect(help).toContain("flisk export render");
    expect(help).toContain("flisk export wrangler --resource api --dry-run");
    expect(help).toContain("flisk export compose --out ./out");
    expect(help).toContain("flisk export sevalla --dry-run");
  });

  it.each([[["import"]], [["export"]]])("%j lists -h, --help", (path) => {
    expect(helpOf(path)).toMatch(/-h, --help/);
  });
});

describe("flisk import and flisk export --version (#183)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [["import", "--version"]],
    [["import", "-V"]],
    [["import", "--version", "--dry-run"]],
    [["import", "compose", "--version"]],
    [["import", "tiltfile", "-V"]],
    [["export", "--version"]],
    [["export", "-V", "--dry-run"]],
  ])("%j prints the flisk version and runs nothing", async (argv) => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await createProgram().parseAsync(argv, { from: "user" });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(pkg.version);
  });
});
