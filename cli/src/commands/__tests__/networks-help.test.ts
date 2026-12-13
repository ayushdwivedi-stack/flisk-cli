// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { expect, it } from "vitest";
import { createTempDir, runFlisk } from "../../test-support/index.js";
import { COMMAND_GROUPS } from "../help.js";
import { networksCommand } from "../networks.js";

it("shows examples in networks help", () => {
  let help = "";
  networksCommand.configureOutput({ writeOut: (text) => (help += text) });
  networksCommand.outputHelp();
  expect(help).toContain("Examples:");
  expect(help).toContain("flisk networks --stack shop");
});

it("lists every registered networks alias in the root help", () => {
  const entry = COMMAND_GROUPS.flatMap((group) => group.commands).find((command) =>
    command.name.startsWith("networks"),
  );
  const listed = entry?.name.split(", ") ?? [];
  for (const alias of networksCommand.aliases()) {
    expect(listed).toContain(alias);
  }
});

it.each(["networks", "urls", "traefik"])("lists the same aliases in %s and root help", (alias) => {
  const cwd = createTempDir();
  const root = runFlisk(["--help"], { cwd });
  const command = runFlisk([alias, "--help"], { cwd });
  expect(root.status).toBe(0);
  expect(command.status).toBe(0);
  const aliasList = root.stdout.match(/^\s+networks(?:, [\w-]+)+/m)?.[0].trim();
  expect(aliasList).toBe("networks, urls, traefik");
  expect(command.stdout.split(/\r?\n/)[0]).toBe(
    `Usage: flisk ${aliasList?.split(", ").join("|")} [options]`,
  );
});
