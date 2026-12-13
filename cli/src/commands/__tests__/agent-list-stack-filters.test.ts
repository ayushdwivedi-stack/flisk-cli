// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { createTempProject, parseEnvelope, runFlisk } from "../../test-support/index.js";

function createAgentProject(): string {
  return createTempProject({
    stacks: { app: { bot: { appType: "agent", port: 4000 } } },
    resources: { loner: { appType: "agent", port: 6000 } },
  });
}

describe("agent list stack filter options", () => {
  describe.each([false, true])("with json=%s", (json) => {
    it.each([
      ["--no-stack", "--stack", "app"],
      ["--stack", "app", "--no-stack"],
      ["-s", "app", "--no-stack"],
    ])("rejects conflicting filters %j as usage errors", (...args) => {
      const result = runFlisk(["agent", "list", ...args, ...(json ? ["--json"] : [])], {
        cwd: createAgentProject(),
      });

      expect(result.status).toBe(2);
      const message = json ? String(parseEnvelope(result.stdout).errors[0].message) : result.stderr;
      expect(message).toContain("--stack");
      expect(message).toContain("--no-stack");
      expect(message).toContain("cannot be used with");
      if (json) {
        expect(parseEnvelope(result.stdout)).toMatchObject({
          data: null,
          errors: [{ code: "USAGE" }],
        });
      }
    });

    it.each([
      { args: ["--stack", "app"], included: "bot", excluded: "loner" },
      { args: ["--no-stack"], included: "loner", excluded: "bot" },
    ])("keeps the $args filter working alone", ({ args, included, excluded }) => {
      const result = runFlisk(["agent", "list", ...args, ...(json ? ["--json"] : [])], {
        cwd: createAgentProject(),
      });

      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain(included);
      expect(result.stdout).not.toContain(excluded);
    });
  });
});
