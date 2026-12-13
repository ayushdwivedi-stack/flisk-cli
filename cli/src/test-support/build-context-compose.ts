// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import fs from "node:fs";
import path from "node:path";

/** The Compose file from issue #184: a missing build context, a present one without a Dockerfile, and a good one. */
export const BUILD_CONTEXT_COMPOSE = [
  "services:",
  "  web:",
  "    build: ./nodir",
  '    ports: ["8000:8000"]',
  "  api:",
  "    build: ./api",
  '    ports: ["8001:8000"]',
  "  good:",
  "    build: ./sub",
  '    ports: ["8002:8000"]',
  "",
].join("\n");

/** The service.json files the pinned importer writes for BUILD_CONTEXT_COMPOSE. */
export const BUILD_CONTEXT_SERVICE_MANIFESTS: Record<string, Record<string, unknown>> = {
  web: {
    appType: "bring-your-own",
    port: 8000,
    buildContext: "../../../nodir",
    dockerfile: "Dockerfile",
  },
  api: {
    appType: "bring-your-own",
    port: 8001,
    buildContext: "../../../api",
    dockerfile: "Dockerfile",
  },
  good: {
    appType: "bring-your-own",
    port: 8002,
    buildContext: "../../../sub",
    dockerfile: "Dockerfile",
  },
};

/** Writes BUILD_CONTEXT_SERVICE_MANIFESTS under `dir/services/g-svc/<service>/service.json`. */
export function writeBuildContextServiceManifests(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const [service, manifest] of Object.entries(BUILD_CONTEXT_SERVICE_MANIFESTS)) {
    const file = path.join(dir, "services", "g-svc", service, "service.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
    files[service] = file;
  }
  return files;
}

/** The three services of BUILD_CONTEXT_COMPOSE, in the order the importer prints them. */
export const BUILD_CONTEXT_PLAN_SERVICES: ReadonlyArray<{
  name: string;
  dir: string;
  port: number;
}> = [
  { name: "web", dir: "nodir", port: 8000 },
  { name: "api", dir: "api", port: 8001 },
  { name: "good", dir: "sub", port: 8002 },
];

/**
 * What the pinned importer prints for BUILD_CONTEXT_COMPOSE, built from the service table so
 * the three near-identical service blocks are spelled out once.
 */
export function buildContextPlan(): string {
  const lines: string[] = [
    "Found 3 service(s) and 0 job(s) in /tmp/g",
    "Read only: docker-compose.yml. Lines below name what was not translated.",
    "",
    "  .flisk/project.json  [create Flisk project]",
    "",
  ];
  for (const service of BUILD_CONTEXT_PLAN_SERVICES) {
    lines.push(
      `  ${service.name}  (service, ${service.dir}/)`,
      "    from:      docker-compose.yml [compose]",
      `    build:     ${service.dir}/ with Dockerfile`,
      `    port:      ${service.port} (from Compose)`,
      "    proxy:     routed through Traefik",
      "    health:    / (assumed)",
      `    write:     services/g-svc/${service.name}/service.json  [create]`,
      "    note:      health path / is assumed: no HTTP health path could be read from Compose. Traefik routes only while it answers 2xx or 3xx",
      "",
    );
  }
  lines.push(
    "Skipped / not fully imported:",
    "  docker-compose.yml [compose]: restart not set for web, api, good: Flisk restarts them (unless-stopped), where Compose would not restart them after a crash or a reboot",
    "",
  );
  for (const service of BUILD_CONTEXT_PLAN_SERVICES) {
    lines.push(`  wrote services/g-svc/${service.name}/service.json`);
  }
  lines.push("", "Wrote 3 service.json file(s).", "");
  return lines.join("\n");
}
