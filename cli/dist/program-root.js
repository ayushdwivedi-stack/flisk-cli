// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
/**
 * The root Commander program's shared shape: name, description, global options, version,
 * output colours and the colourful `help` command.
 *
 * `program.ts` (the full program for tests, MCP parity and completion generation),
 * `commands/command-specs.ts` (the lightweight help/validation program) and the lazy
 * command runner in `cli.ts` all build on this, so their global options and help output
 * can never drift.
 */
import chalk from "chalk";
import { Command, Help, Option } from "commander";
import pkg from "../package.json" with { type: "json" };
import { showHelp } from "./commands/help.js";
// Commander creates implicit help separately for each command.
export function standardizeCommandHelp(command) {
    command.configureHelp({
        commandUsage(cmd) {
            const usage = Help.prototype.commandUsage.call(this, cmd);
            const aliases = cmd.aliases();
            // Commander includes only the first alias in the usage line.
            if (aliases.length < 2)
                return usage;
            const original = `${cmd.name()}|${aliases[0]} ${cmd.usage()}`;
            const names = [cmd.name(), ...aliases].join("|");
            return `${usage.slice(0, -original.length)}${names} ${cmd.usage()}`;
        },
        ...command.configureHelp(),
        optionDescription(option) {
            if (option.flags === "-h, --help")
                return "Show help";
            return Help.prototype.optionDescription.call(this, option);
        },
        subcommandDescription(subcommand) {
            if (subcommand.name() === "help")
                return "Show help for a command";
            return Help.prototype.subcommandDescription.call(this, subcommand);
        },
    });
    for (const subcommand of command.commands)
        standardizeCommandHelp(subcommand);
}
/** Builds the root program with no subcommands attached yet. */
export function createRootProgram() {
    const program = new Command();
    program
        .name("flisk")
        .description("Flisk: local development for multi-service apps, started with one command.")
        .enablePositionalOptions()
        .version(pkg.version, "-v, --version", "Show the version number (honours --json)")
        .option("--verbose", "Show the error details that commands hide", false)
        .option("--template <name>", "Create a project from a starter template in one command (see the names with: flisk project --list)")
        .option("--dir <path>", "Directory to create the demo or template in (default: the template name)")
        .addOption(new Option("--project <path>", "Deprecated alias for --dir (use --dir <path> instead)").hideHelp())
        .option("--reset", "Remove demo folders and their host dependencies, then exit")
        .configureOutput({
        outputError: (str, write) => write(chalk.red(str)),
        writeOut: (str) => process.stdout.write(str),
        writeErr: (str) => process.stderr.write(str),
    });
    program.helpCommand("help [command]", "Show help for a command");
    // Render root help directly. The --help event runs after Commander writes its own help.
    program.outputHelp = () => {
        showHelp();
        process.exit(0);
    };
    return program;
}
