// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  interpolateComposeVars,
  parseDotEnv,
  syncImportedEnvPlaceholders,
  unresolvedEnvPlaceholderFindings,
} from "../env-interpolation.js";

describe("import env interpolation (#589)", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "flisk-import-env-"));
    dirs.push(dir);
    return dir;
  }

  it("parses .env files with comments, quotes, and export prefix", () => {
    expect(
      parseDotEnv(
        [
          "# comment",
          "TAG=1.27",
          'DB_HOST="db" # inline comment',
          "SINGLE='val with # hash'",
          "export PORT=8080",
        ].join("\n"),
      ),
    ).toEqual({
      TAG: "1.27",
      DB_HOST: "db",
      SINGLE: "val with # hash",
      PORT: "8080",
    });
  });

  it("interpolates ${VAR}, ${VAR:-default}, and records missing variables", () => {
    const env = { TAG: "1.27", EMPTY: "" };
    expect(interpolateComposeVars("nginx:${TAG:-latest}", env)).toEqual({
      value: "nginx:1.27",
      unresolved: [],
    });
    expect(interpolateComposeVars("nginx:${MISSING_TAG:-latest}", env)).toEqual({
      value: "nginx:latest",
      unresolved: [],
    });
    expect(interpolateComposeVars("nginx:${EMPTY:-latest}", env)).toEqual({
      value: "nginx:latest",
      unresolved: [],
    });
    expect(interpolateComposeVars("${DB_HOST}", env)).toEqual({
      value: "${DB_HOST}",
      unresolved: ["DB_HOST"],
    });
    expect(interpolateComposeVars("$$literal-${DB_HOST}", env)).toEqual({
      value: "$literal-${DB_HOST}",
      unresolved: ["DB_HOST"],
    });
  });

  it("resolves placeholders in written service.json from .env and reports unresolved ones", () => {
    const dir = makeTempDir();
    const apiDir = join(dir, "services", "src", "api");
    const workerDir = join(dir, "services", "src", "worker");
    mkdirSync(apiDir, { recursive: true });
    mkdirSync(workerDir, { recursive: true });

    writeFileSync(join(dir, ".env"), "TAG=1.27\nDB_HOST=db\n", "utf-8");

    const apiManifest = join(apiDir, "service.json");
    writeFileSync(
      apiManifest,
      JSON.stringify(
        {
          name: "api",
          image: "nginx:${TAG:-latest}",
          env: { DB: "${DB_HOST}", FALLBACK: "${OPT:-yes}" },
        },
        null,
        2,
      ),
      "utf-8",
    );

    const workerManifest = join(workerDir, "service.json");
    writeFileSync(
      workerManifest,
      JSON.stringify(
        {
          name: "worker",
          image: "busybox:${MISSING_IMAGE_TAG}",
          env: { STATIC: "plain" },
        },
        null,
        2,
      ),
      "utf-8",
    );

    const result = syncImportedEnvPlaceholders(
      [
        { name: "api", write: { path: apiManifest, action: "create" } },
        { name: "worker", write: { path: workerManifest, action: "create" } },
      ],
      dir,
      { processEnv: {} },
    );

    expect(result.repaired).toEqual([apiManifest]);
    expect(JSON.parse(readFileSync(apiManifest, "utf-8"))).toEqual({
      name: "api",
      image: "nginx:1.27",
      env: { DB: "db", FALLBACK: "yes" },
    });

    expect(result.unresolved).toEqual([
      { service: "worker", path: workerManifest, variables: ["MISSING_IMAGE_TAG"] },
    ]);
    expect(unresolvedEnvPlaceholderFindings(result.unresolved)).toEqual([
      {
        label:
          "worker: unresolved placeholder(s) ${MISSING_IMAGE_TAG} (not set in .env or environment)",
        anchor: "cov-env-interpolation",
      },
    ]);
  });

  it("leaves manifests without placeholders and exists-kept files unchanged", () => {
    const dir = makeTempDir();
    const apiDir = join(dir, "services", "src", "api");
    mkdirSync(apiDir, { recursive: true });
    const manifestPath = join(apiDir, "service.json");
    const original = `${JSON.stringify({ name: "api", image: "nginx:1.27" }, null, 2)}\n`;
    writeFileSync(manifestPath, original, "utf-8");

    const result = syncImportedEnvPlaceholders(
      [{ name: "api", write: { path: manifestPath, action: "create" } }],
      dir,
      { processEnv: {} },
    );

    expect(result.repaired).toEqual([]);
    expect(result.unresolved).toEqual([]);
    expect(readFileSync(manifestPath, "utf-8")).toBe(original);
  });
});
