// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { createTempProject, parseEnvelope, runFlisk } from "../../test-support/index.js";

const modes = ["--raw", "--json", "--json-legacy"];
const pairs = modes.flatMap((first) =>
  modes.filter((second) => second !== first).map((second) => [first, second]),
);
const conflicts = [
  ...pairs,
  ...pairs.map((pair) => [...pair, ...modes.filter((mode) => !pair.includes(mode))]),
];

function project(): string {
  return createTempProject({
    resources: {
      api: { appType: "backend", port: 4100, command: "node server.js" },
    },
  });
}

describe("networks output modes", () => {
  it.each(conflicts.map((flags) => ({ flags })))(
    "rejects conflicting output modes $flags",
    ({ flags }) => {
      const result = runFlisk(["networks", ...flags], { cwd: project() });
      expect(result.status).toBe(2);
      if (flags.includes("--json")) {
        const envelope = parseEnvelope(result.stdout);
        expect(envelope.data).toBeNull();
        expect(envelope.errors[0]?.code).toBe("USAGE");
        expect(envelope.errors[0]?.message).toContain("cannot be used with");
        expect(result.stderr).toContain("cannot be used with");
      } else {
        expect(result.stdout).toBe("");
        expect(result.stderr).toContain("cannot be used with");
      }
    },
  );

  it.each(modes)("keeps %s usable on its own", (mode) => {
    const result = runFlisk(["networks", mode], { cwd: project() });
    expect(result.status).toBe(0);
    if (mode === "--json") {
      expect(parseEnvelope(result.stdout).data).toMatchObject({
        services: [expect.objectContaining({ name: "api", url: "http://localhost:4100" })],
      });
    } else if (mode === "--json-legacy") {
      expect(JSON.parse(result.stdout)).toEqual([
        expect.objectContaining({ name: "api", url: "http://localhost:4100" }),
      ]);
    } else {
      expect(result.stdout.trim()).toBe("http://localhost:4100");
    }
  });
});
