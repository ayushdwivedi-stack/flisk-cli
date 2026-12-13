// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { mkdirSync, writeFileSync } from "node:fs";
import path, { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createTempDir } from "../../../test-support/index.js";
import {
  findMissingBuildContexts,
  missingBuildContextFindings,
  syncImportedBuildContexts,
} from "../build-contexts.js";
import type { ImportPlannedService } from "../plan.js";

/** A planned service with the importer's `dir/ with Dockerfile` build claim. */
function plannedService(
  name: string,
  build: { context: string; dockerfile?: string },
  write?: { path: string; action: "create" | "exists-kept" | "overwrite" },
): ImportPlannedService {
  return {
    name,
    kind: "service",
    build,
    ...(write ? { write } : {}),
    dependsOn: [],
    notes: [],
  };
}

/**
 * A fake filesystem: the directories and files that exist, by absolute path.
 * Keys are normalised with the same path API the code under test uses for its
 * lookups, so a POSIX-literal fixture key still matches a Windows lookup such as
 * `C:\tmp\g\api` (#184 review). `pathApi` is injectable so a test can prove
 * both separator styles from any CI platform.
 */
function fakeStat(existing: { dirs?: string[]; files?: string[] }, pathApi: typeof path = path) {
  const dirs = new Set((existing.dirs ?? []).map((entry) => pathApi.resolve(entry)));
  const files = new Set((existing.files ?? []).map((entry) => pathApi.resolve(entry)));
  return (entry: string) => {
    if (dirs.has(entry)) return { isDirectory: () => true, isFile: () => false };
    if (files.has(entry)) return { isDirectory: () => false, isFile: () => true };
    return undefined;
  };
}

describe("findMissingBuildContexts (#184)", () => {
  it("names a build context directory that does not exist", () => {
    const missing = findMissingBuildContexts(
      [plannedService("web", { context: "nodir", dockerfile: "Dockerfile" })],
      "/tmp/g",
      fakeStat({ dirs: ["/tmp/g"] }),
    );
    expect(missing).toEqual([
      { service: "web", context: "nodir", dockerfile: "Dockerfile", missing: "context" },
    ]);
  });

  it("names a Dockerfile that does not exist inside a present context", () => {
    const missing = findMissingBuildContexts(
      [plannedService("web", { context: "api", dockerfile: "Dockerfile" })],
      "/tmp/g",
      fakeStat({ dirs: ["/tmp/g", "/tmp/g/api"] }),
    );
    expect(missing).toEqual([
      { service: "web", context: "api", dockerfile: "Dockerfile", missing: "dockerfile" },
    ]);
  });

  it("names a custom Dockerfile from a long-form build that is not there", () => {
    const missing = findMissingBuildContexts(
      [plannedService("web", { context: "nodir", dockerfile: "Custom.Dockerfile" })],
      "/tmp/g",
      fakeStat({ dirs: ["/tmp/g"] }),
    );
    expect(missing).toEqual([
      {
        service: "web",
        context: "nodir",
        dockerfile: "Custom.Dockerfile",
        missing: "context",
      },
    ]);
  });

  it("is silent when the context and Dockerfile both exist", () => {
    const missing = findMissingBuildContexts(
      [
        plannedService("web", { context: "api", dockerfile: "Dockerfile" }),
        plannedService("other", { context: ".", dockerfile: "Dockerfile" }),
      ],
      "/tmp/g",
      fakeStat({
        dirs: ["/tmp/g", "/tmp/g/api"],
        files: ["/tmp/g/api/Dockerfile", "/tmp/g/Dockerfile"],
      }),
    );
    expect(missing).toEqual([]);
  });

  it("is silent for a real present context and Dockerfile, on the platform's own paths", () => {
    const dir = createTempDir("flisk-build-context-");
    mkdirSync(join(dir, "api"));
    writeFileSync(join(dir, "api", "Dockerfile"), "FROM node:22\n");
    writeFileSync(join(dir, "Dockerfile"), "FROM node:22\n");
    const missing = findMissingBuildContexts(
      [
        plannedService("web", { context: "api", dockerfile: "Dockerfile" }),
        plannedService("other", { context: ".", dockerfile: "Dockerfile" }),
      ],
      dir,
    );
    expect(missing).toEqual([]);
  });

  it("matches POSIX- and Windows-style fixture keys through the same path API as the lookup", () => {
    // The fixture keys stay POSIX literals for readability; the fake filesystem
    // and the production lookup each push them through one path API, so the
    // test must pass under both separator styles. `path.win32` runs the Windows
    // rules from POSIX CI too, pinning the behaviour Windows CI relies on: a
    // present directory must never be reported as a missing context.
    for (const pathApi of [path.posix, path.win32]) {
      const stat = fakeStat(
        { dirs: ["/tmp/g", "/tmp/g/api"], files: ["/tmp/g/api/Dockerfile"] },
        pathApi,
      );
      // The production lookups are `resolve(dir, context)` and
      // `join(contextPath, dockerfile)`; resolve them the same way here.
      const contextPath = pathApi.resolve("/tmp/g", "api");
      expect(stat(contextPath)?.isDirectory()).toBe(true);
      expect(stat(pathApi.join(contextPath, "Dockerfile"))?.isFile()).toBe(true);
      // A context that is genuinely absent still reads as missing on both.
      expect(stat(pathApi.resolve("/tmp/g", "nodir"))).toBeUndefined();
    }
  });

  it("passes lookups built with the platform path API, not fixture literals", () => {
    const contextPath = resolve("/tmp/g", "api");
    const lookups: string[] = [];
    findMissingBuildContexts(
      [plannedService("web", { context: "api", dockerfile: "Dockerfile" })],
      "/tmp/g",
      (entry) => {
        lookups.push(entry);
        return entry === contextPath ? { isDirectory: () => true, isFile: () => false } : undefined;
      },
    );
    expect(lookups).toEqual([contextPath, join(contextPath, "Dockerfile")]);
  });

  it("ignores services with no build claim", () => {
    const service: ImportPlannedService = {
      name: "db",
      kind: "service",
      image: "postgres:16",
      dependsOn: [],
      notes: [],
    };
    expect(findMissingBuildContexts([service], "/tmp/g", fakeStat({}))).toEqual([]);
  });
});

describe("missingBuildContextFindings (#184)", () => {
  it("names the missing path, so the coverage block can quote it", () => {
    const findings = missingBuildContextFindings(
      [
        plannedService("web", { context: "nodir", dockerfile: "Dockerfile" }),
        plannedService("api", { context: "svc", dockerfile: "Dockerfile" }),
      ],
      "/tmp/g",
      fakeStat({ dirs: ["/tmp/g", "/tmp/g/svc"] }),
    );
    expect(findings).toEqual([
      {
        label: 'web: build context "nodir" does not exist; build is not imported',
        anchor: "cov-build-context",
      },
      {
        label:
          'api: Dockerfile "Dockerfile" not found in build context "svc"; Dockerfile is not imported',
        anchor: "cov-build-context",
      },
    ]);
  });

  it("is empty when every claimed build is on disk", () => {
    expect(
      missingBuildContextFindings(
        [plannedService("web", { context: "api", dockerfile: "Dockerfile" })],
        "/tmp/g",
        fakeStat({ dirs: ["/tmp/g", "/tmp/g/api"], files: ["/tmp/g/api/Dockerfile"] }),
      ),
    ).toEqual([]);
  });
});

describe("syncImportedBuildContexts (#184)", () => {
  /** A fake service.json store: read returns the manifest, write records the update. */
  function fakeStore(manifests: Record<string, Record<string, unknown>>) {
    const written: Record<string, string> = {};
    return {
      readFile: (path: string) =>
        path in manifests ? `${JSON.stringify(manifests[path])}\n` : null,
      writeFile: (path: string, content: string) => {
        written[path] = content;
      },
      written,
    };
  }

  it("removes buildContext and dockerfile when the context is missing", () => {
    const store = fakeStore({
      "services/g-svc/web/service.json": {
        appType: "bring-your-own",
        port: 8000,
        buildContext: "../../../nodir",
        dockerfile: "Dockerfile",
      },
    });
    const changed = syncImportedBuildContexts(
      [
        plannedService(
          "web",
          { context: "nodir", dockerfile: "Dockerfile" },
          { path: "services/g-svc/web/service.json", action: "create" },
        ),
      ],
      "/tmp/g",
      { ...store, stat: fakeStat({ dirs: ["/tmp/g"] }) },
    );
    expect(changed).toEqual(["services/g-svc/web/service.json"]);
    expect(JSON.parse(store.written["services/g-svc/web/service.json"] as string)).toEqual({
      appType: "bring-your-own",
      port: 8000,
    });
  });

  it("removes only dockerfile when the context exists but the Dockerfile does not", () => {
    const store = fakeStore({
      "services/g-svc/web/service.json": {
        appType: "bring-your-own",
        port: 8000,
        buildContext: "../../../api",
        dockerfile: "Dockerfile",
      },
    });
    const changed = syncImportedBuildContexts(
      [
        plannedService(
          "web",
          { context: "api", dockerfile: "Dockerfile" },
          { path: "services/g-svc/web/service.json", action: "create" },
        ),
      ],
      "/tmp/g",
      { ...store, stat: fakeStat({ dirs: ["/tmp/g", "/tmp/g/api"] }) },
    );
    expect(changed).toEqual(["services/g-svc/web/service.json"]);
    expect(JSON.parse(store.written["services/g-svc/web/service.json"] as string)).toEqual({
      appType: "bring-your-own",
      port: 8000,
      buildContext: "../../../api",
    });
  });

  it("leaves a manifest alone when the claimed build is on disk", () => {
    const store = fakeStore({
      "services/g-svc/web/service.json": {
        appType: "bring-your-own",
        port: 8000,
        buildContext: "../../../api",
        dockerfile: "Dockerfile",
      },
    });
    const changed = syncImportedBuildContexts(
      [
        plannedService(
          "web",
          { context: "api", dockerfile: "Dockerfile" },
          { path: "services/g-svc/web/service.json", action: "create" },
        ),
      ],
      "/tmp/g",
      {
        ...store,
        stat: fakeStat({ dirs: ["/tmp/g", "/tmp/g/api"], files: ["/tmp/g/api/Dockerfile"] }),
      },
    );
    expect(changed).toEqual([]);
    expect(store.written).toEqual({});
  });

  it("leaves a manifest the importer kept (exists-kept) alone", () => {
    const store = fakeStore({
      "services/g-svc/web/service.json": {
        appType: "bring-your-own",
        port: 8000,
        buildContext: "../../../nodir",
        dockerfile: "Dockerfile",
      },
    });
    const changed = syncImportedBuildContexts(
      [
        plannedService(
          "web",
          { context: "nodir", dockerfile: "Dockerfile" },
          { path: "services/g-svc/web/service.json", action: "exists-kept" },
        ),
      ],
      "/tmp/g",
      { ...store, stat: fakeStat({ dirs: ["/tmp/g"] }) },
    );
    expect(changed).toEqual([]);
    expect(store.written).toEqual({});
  });

  it("leaves a manifest alone when there is no write path or bad JSON", () => {
    const store = fakeStore({
      "services/g-svc/web/service.json": {
        appType: "bring-your-own",
        buildContext: "../../../nodir",
        dockerfile: "Dockerfile",
      },
    });
    const changed = syncImportedBuildContexts(
      [
        plannedService("web", { context: "nodir", dockerfile: "Dockerfile" }),
        plannedService(
          "broken",
          { context: "nodir", dockerfile: "Dockerfile" },
          { path: "services/g-svc/broken/service.json", action: "create" },
        ),
      ],
      "/tmp/g",
      {
        readFile: (path) =>
          path.endsWith("broken/service.json") ? "not json" : store.readFile(path),
        writeFile: store.writeFile,
        stat: fakeStat({ dirs: ["/tmp/g"] }),
      },
    );
    expect(changed).toEqual([]);
    expect(store.written).toEqual({});
  });
});
