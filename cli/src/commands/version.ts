// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { Command } from "commander";
import { createMachineEnvelope } from "../utils/machine-output.js";
import { getBuildCommit, getPackageVersion } from "../utils/paths.js";

export const versionCommand = new Command("version")
  .description("Show the version number")
  .alias("v")
  .option("-v, --verbose", "Display verbose version with build commit SHA", false)
  .option("--json", "Output a versioned JSON envelope", false)
  .action((options: { verbose?: boolean; json?: boolean }) => {
    const version = getPackageVersion();
    const isJson = Boolean(
      options.json || versionCommand.opts().json || versionCommand.parent?.opts().json,
    );
    const commit = getBuildCommit();
    if (isJson) {
      console.log(
        JSON.stringify(
          createMachineEnvelope({
            version,
            commit,
          }),
        ),
      );
      return;
    }
    const isVerbose = Boolean(
      options.verbose || versionCommand.opts().verbose || versionCommand.parent?.opts().verbose,
    );
    if (isVerbose) {
      if (commit) {
        console.log(`${version} (${commit})`);
      } else {
        console.log(version);
      }
    } else {
      console.log(version);
    }
  });
