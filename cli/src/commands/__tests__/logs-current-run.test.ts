// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createTempProject, parseEnvelope, runFlisk } from "../../test-support/index.js";
import { nativeLogPath, writeNativeRunState } from "../../utils/native-runtime/state.js";

it("defaults to the current native run and keeps the previous run addressable", () => {
  const root = createTempProject({
    resources: {
      api: { appType: "backend", command: "node server.js", port: 3000 },
    },
  });
  const at = (ms: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, 0, ms)).toISOString();
  writeNativeRunState(root, {
    pid: process.pid,
    startedAt: at(4),
    services: { api: { pid: process.pid, ready: true } },
  });
  writeFileSync(
    nativeLogPath(root, "api"),
    [
      `${at(1)} [flisk] run 1 started (pid 111)`,
      `${at(2)} #1 port is already allocated`,
      `${at(3)} [flisk] run 1 exited (code 125)`,
      `${at(5)} [flisk] run 2 started (pid 222)`,
      `${at(6)} #2 ready on port 3000`,
      `${at(7)} #3 health check passed`,
      "",
    ].join("\n"),
  );

  const logs = (...args: string[]) =>
    runFlisk(["logs", "--service", "api", ...args], { cwd: root });
  const text = logs();
  expect(text.status).toBe(0);
  expect(text.stdout).toContain("ready on port 3000");
  expect(text.stdout).not.toContain("already allocated");

  const json = logs("--json", "--after", "1", "--grep", "ready", "--context", "1");
  expect(json.status).toBe(0);
  expect(parseEnvelope(json.stdout).data.lines).toMatchObject([
    { run: "2", text: "ready on port 3000", match: true },
    { run: "2", text: "health check passed", match: false },
  ]);

  const previous = logs("--run", "previous");
  expect(previous.status).toBe(0);
  expect(previous.stdout).toContain("run 1");
  expect(previous.stdout).toContain("already allocated");
  expect(previous.stdout).not.toContain("health check passed");
});
