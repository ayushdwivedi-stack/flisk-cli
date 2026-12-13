import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createTempProject, parseEnvelope, runFlisk } from "../../test-support/index.js";

it("explains the stack command for `stack create <name>`", () => {
  const result = runFlisk(["stack", "create", "web", "--json"], { cwd: createTempProject() });
  expect(result.status).toBe(1);
  expect(parseEnvelope(result.stdout).errors[0]).toEqual(
    expect.objectContaining({
      suggestions: expect.arrayContaining(["flisk stack web --resources <name>"]),
    }),
  );
});

function addResource(root: string, name: string, stack = ""): string {
  const dir = join(root, "services", "main", name);
  mkdirSync(dir, { recursive: true });
  const manifest = join(dir, "service.json");
  writeFileSync(
    manifest,
    JSON.stringify({
      schemaVersion: 1,
      appName: name,
      appType: "backend",
      runtime: "bun",
      stack,
      port: 4100,
    }),
  );
  return manifest;
}

it("prints a --yes command for `stack assign <resource> <stack>` without a TTY, and it works", () => {
  const root = createTempProject();
  const manifest = addResource(root, "web");
  const first = runFlisk(["stack", "assign", "web", "shop"], { cwd: root });
  const output = first.stdout + first.stderr;
  expect(first.status).toBe(1);
  expect(output).toContain("Use: flisk stack shop --resources web --yes");
  expect(output).not.toContain("naming the stack first");

  const second = runFlisk(["stack", "shop", "--resources", "web", "--yes"], { cwd: root });
  expect(second.status).toBe(0);
  expect(JSON.parse(readFileSync(manifest, "utf8")).stack).toBe("shop");
});

it("tells the user to --move a resource that is already in another stack", () => {
  const root = createTempProject();
  const manifest = addResource(root, "web", "main");
  const first = runFlisk(["stack", "assign", "web", "shop"], { cwd: root });
  const output = first.stdout + first.stderr;
  expect(first.status).toBe(1);
  expect(output).toContain(
    "web is in stack main. Move it with: flisk stack shop --move --resources web --yes",
  );
  expect(JSON.parse(readFileSync(manifest, "utf8")).stack).toBe("main");
});
