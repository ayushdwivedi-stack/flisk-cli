// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTempDir, freePort } from "../../test-support/index.js";
import { formatNativeFailureLine, runNativeUp, runVariables } from "../native-up.js";

const originalEnv = process.env;

afterEach(() => {
  vi.unstubAllEnvs();
  // A test that replaced process.env outright gets the real object back.
  process.env = originalEnv;
});

/** Runs `fn` with `process.env` replaced by `env`. Only a replaced object can hold a real `undefined` value: assigning `env.X = undefined` stores the string "undefined". */
function withShellEnv<T>(env: NodeJS.ProcessEnv, fn: () => T): T {
  process.env = env;
  try {
    return fn();
  } finally {
    process.env = originalEnv;
  }
}

describe("runVariables", () => {
  it("returns only the shell's variables when the project has no .env file", () => {
    const root = createTempDir();
    const shell = { ...process.env, FLISK_NU_SHELL_ONLY: "from-shell" };

    const vars = withShellEnv(shell, () => runVariables(root));

    expect(vars).toEqual({
      ...shell,
      FLISK_CHECKOUT_ID: expect.any(String),
      FLISK_CHECKOUT_NAME: expect.any(String),
    });
  });

  it("uses a .env value the shell does not set", () => {
    const root = createTempDir();
    writeFileSync(join(root, ".env"), "FLISK_NU_FILE_ONLY=from-file\n");
    vi.stubEnv("FLISK_NU_FILE_ONLY", undefined);

    expect(runVariables(root).FLISK_NU_FILE_ONLY).toBe("from-file");
  });

  it("lets the shell win when the .env and the shell set the same name", () => {
    const root = createTempDir();
    writeFileSync(join(root, ".env"), "FLISK_NU_SHARED=from-file\n");
    vi.stubEnv("FLISK_NU_SHARED", "from-shell");

    expect(runVariables(root).FLISK_NU_SHARED).toBe("from-shell");
  });

  it("reads envFilePath instead of <projectRoot>/.env when given", () => {
    const root = createTempDir();
    writeFileSync(join(root, ".env"), "FLISK_NU_PROJECT_ENV=from-dotenv\n");
    writeFileSync(join(root, "custom.env"), "FLISK_NU_CUSTOM_ENV=from-custom\n");
    vi.stubEnv("FLISK_NU_PROJECT_ENV", undefined);
    vi.stubEnv("FLISK_NU_CUSTOM_ENV", undefined);

    const vars = runVariables(root, join(root, "custom.env"));

    expect(vars.FLISK_NU_CUSTOM_ENV).toBe("from-custom");
    expect(vars).not.toHaveProperty("FLISK_NU_PROJECT_ENV");
  });

  it("drops shell entries whose value is undefined instead of blanking a .env value", () => {
    const root = createTempDir();
    writeFileSync(join(root, ".env"), "FLISK_NU_KEPT=from-file\n");
    const shell = {
      ...process.env,
      FLISK_NU_KEPT: undefined,
      FLISK_NU_GONE: undefined,
    };

    const vars = withShellEnv(shell, () => runVariables(root));

    expect(vars.FLISK_NU_KEPT).toBe("from-file");
    expect(vars).not.toHaveProperty("FLISK_NU_GONE");
  });

  it("previews services and reports missing toolchain problems under --dry-run instead of exiting 1", async () => {
    const root = createTempDir();
    const port = await freePort();
    mkdirSync(join(root, ".flisk"), { recursive: true });
    writeFileSync(
      join(root, ".flisk", "project.json"),
      JSON.stringify({ version: "1.0.0", project: { name: "app1" } }),
    );
    const emitted: Array<Record<string, unknown>> = [];
    const logs: string[] = [];
    const warns: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    });
    vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => {
      warns.push(args.map(String).join(" "));
    });

    await runNativeUp({
      projectRoot: root,
      selected: [
        {
          name: "app1-web",
          type: "frontend",
          stack: "app",
          path: join(root, "services", "web"),
          configPath: join(root, "services", "web", "service.json"),
          config: {
            appName: "app1-web",
            name: "app1-web",
            appType: "frontend",
            stack: "app",
            port,
            command: `definitely-missing-binary-for-dry-run-test --port ${port}`,
          },
        },
      ],
      stackName: "app",
      dependencies: [],
      dryRun: true,
      quiet: false,
      emit: (data: Record<string, unknown>) => {
        emitted.push(data);
      },
    });

    expect(logs.join("\n")).toContain("Would start");
    expect(logs.join("\n")).toContain("app1-web");
    expect(warns.join("\n")).toContain("definitely-missing-binary-for-dry-run-test");
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({
      ok: true,
      dryRun: true,
      runtime: "native",
      services: ["app1-web"],
    });
    const problems = emitted[0]?.problems as Array<{ message: string }> | undefined;
    expect(Array.isArray(problems)).toBe(true);
    expect(problems?.[0]?.message).toContain("definitely-missing-binary-for-dry-run-test");
  });

  it("does not repeat the service name prefix in failure lines (#715)", () => {
    expect(
      formatNativeFailureLine({
        name: "app1-web",
        reason: 'app1-web: script "dev" starts vite, which is not installed.',
      }),
    ).toBe('  ✗ app1-web: script "dev" starts vite, which is not installed.');
    expect(
      formatNativeFailureLine({
        name: "api",
        reason: "exited with code 1",
      }),
    ).toBe("  ✗ api: exited with code 1");
  });
});
