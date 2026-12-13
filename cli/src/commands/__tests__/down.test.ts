// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTempProject } from "../../test-support/index.js";
import * as docker from "../../utils/docker.js";
import * as nativeRuntime from "../../utils/native-runtime.js";

const emitted: Array<Record<string, unknown>> = [];

vi.mock("../../utils/json-output.js", () => ({
  createJsonEmitter: () => (data: Record<string, unknown>) => {
    emitted.push(data);
  },
}));

import { downCommand } from "../down.js";

const originalCwd = process.cwd();

function downProject(nativeRun: boolean): string {
  return createTempProject({
    projectJson: { version: "1.0.0", project: { name: "app1" } },
    files: nativeRun
      ? {
          ".flisk/native/run.json": JSON.stringify({
            pid: 999999,
            services: { api: { pid: 999998 } },
          }),
        }
      : {},
  });
}

describe("down command module contract", () => {
  afterEach(() => {
    emitted.length = 0;
    process.chdir(originalCwd);
    vi.restoreAllMocks();
  });

  it("publishes the down command", () => {
    expect(typeof downCommand.parseAsync).toBe("function");
  });

  it("emits the shared runtime, idle, and stopped keys for native and docker --json", async () => {
    const nativeDir = downProject(true);
    vi.spyOn(nativeRuntime, "stopNativeRun").mockResolvedValue({
      wasRunning: true,
      services: ["api"],
      stale: false,
    });
    await downCommand.parseAsync(["node", "flisk", "--project", nativeDir, "--json"], {
      from: "node",
    });
    expect(emitted[0]).toMatchObject({
      ok: true,
      runtime: "native",
      idle: false,
      stopped: ["api"],
    });

    emitted.length = 0;
    vi.restoreAllMocks();
    const dockerDir = downProject(false);
    vi.spyOn(docker, "getContainerRuntimeStatus").mockReturnValue("missing");
    await downCommand.parseAsync(["node", "flisk", "--project", dockerDir, "--json"], {
      from: "node",
    });
    expect(emitted[0]).toMatchObject({
      ok: true,
      runtime: "docker",
      idle: true,
      stopped: [],
    });
  });
});
