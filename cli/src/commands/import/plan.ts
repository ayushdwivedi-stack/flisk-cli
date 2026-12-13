// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

/**
 * Parses the plan the pinned flisk-import prints on stdout (before it writes, or the whole output of
 * a --dry-run), so `flisk import --json` can report it as fields an agent branches on instead of
 * terminal text. The importer has no machine output of its own; the pinned version keeps this format
 * stable, the importer's own text stays on `output`, and a line the parser does not know is left out
 * of the structured fields rather than guessed at.
 */

/** What the plan says happens to one file: a fresh write, a kept file, or a --force overwrite. */
export interface ImportPlannedWrite {
  path: string;
  action: "create" | "exists-kept" | "overwrite";
}

/** The plan's `healthcheck:` line: the command carried into `healthCheck`, or `disabled` for `healthcheck: false`. */
export interface ImportPlannedHealthCheck {
  command?: string[];
  interval?: number;
  timeout?: number;
  retries?: number;
  startPeriod?: number;
  disabled?: boolean;
}

/** One service in the plan, with the decisions the importer made on it. */
export interface ImportPlannedService {
  name: string;
  kind: string;
  /** The service's own directory inside the imported root, when it has one (`api` for `api/`). */
  dir?: string;
  image?: string;
  /** The build context and Dockerfile, split out of the plan's `dir/ with Dockerfile` line. */
  build?: { context: string; dockerfile?: string };
  /** The port the service.json gets, whether Compose named it or the importer assigned it. */
  port?: number;
  /** How the service is reached: "traefik" routes it, "none" keeps it private. */
  proxy?: "traefik" | "none";
  healthCheckPath?: string;
  /** True when the importer assumed the health path instead of reading one from Compose. */
  healthCheckAssumed?: boolean;
  /** The Compose healthcheck carried into `healthCheck`, when the plan prints one (#593). */
  healthCheck?: ImportPlannedHealthCheck;
  dependsOn: string[];
  /** The service.json the plan writes or keeps; absent when the service was rejected. */
  write?: ImportPlannedWrite;
  /** Why the plan's "not written" line rejects this service. */
  notWrittenReason?: string;
  notes: string[];
}

/** A "Skipped / not fully imported" line: the source that was not read and why. */
export interface ImportPlanSkip {
  /** The file (and line, when the importer names one) the skip comes from. */
  source: string;
  /** The importer detector that reported the skip, e.g. "compose". */
  detector?: string;
  reason: string;
  /** The process names a skipped Procfile declares; absent for the importer's own skips. */
  processes?: string[];
}

const RESOLVED_ANCHORS_NOTE = /uses YAML anchors\/aliases; values were read after resolution/i;

/** The plan the importer printed: its services, its skipped sources and the files it will write. */
export interface ImportPlan {
  services: ImportPlannedService[];
  skipped: ImportPlanSkip[];
  /** Every path the plan writes: .flisk/project.json plus each created or overwritten service.json. */
  planned: string[];
  notes?: string[];
}

// `  api  (service, api/)`: two leading spaces, the name, then the kind and an optional directory.
const SERVICE_HEADER = /^ {2}(\S+)\s{2,}\(([^),]+)(?:,\s*(\S[^)]*)\/)?\)$/;
// `  .flisk/project.json  [create Flisk project]`: a planned file line, indented like a service header.
const PLANNED_FILE = /^ {2}(\S+)\s{2,}\[[^\]]+\]$/;
// `    image:     postgres:16`: a four-space `label:` field inside a service block.
const SERVICE_FIELD = /^ {4}([a-z]+):\s+(\S.*)$/;
// `  not written: bad: reason`: a rejected service, printed after the service blocks.
const NOT_WRITTEN = /^ {2}not written:\s+([^:\s][^:]*):\s+(\S.*)$/;
const SKIPPED_HEADER = /^Skipped \/ not fully imported:/;
// `  docker-compose.yml [compose]: restart not set ...`: file[:line], [detector], reason.
const SKIP_LINE = /^ {2}(\S+)\s+\[([^\]]+)\]:\s+(\S.*)$/;

function parseBuild(value: string): { context: string; dockerfile?: string } {
  const match = /^(.*?)\/ with (.+)$/.exec(value);
  if (!match) return { context: value };
  return { context: match[1] || ".", dockerfile: match[2] };
}

function parsePort(value: string): number | undefined {
  const match = /^(\d+)/.exec(value);
  return match ? Number(match[1]) : undefined;
}

function parseProxy(value: string): "traefik" | "none" | undefined {
  if (value === "routed through Traefik") return "traefik";
  if (value.startsWith("none")) return "none";
  return undefined;
}

// `[create]`, `[overwrite (--force)]` and `[exists, kept (use --force to overwrite)]`, by first word.
const WRITE_ACTIONS: Record<string, ImportPlannedWrite["action"]> = {
  create: "create",
  overwrite: "overwrite",
  exists: "exists-kept",
};

function parseWrite(value: string): ImportPlannedWrite | undefined {
  const text = value.trimEnd();
  if (!text.endsWith("]")) return undefined;
  // The tag opens at the first `[` after the previous `]`, so a path that itself contains brackets still parses.
  const open = text.indexOf("[", text.lastIndexOf("]", text.length - 2) + 1);
  if (open < 0 || open === text.length - 2) return undefined;
  const tag = text.slice(open + 1, -1);
  const before = text.slice(0, open);
  const path = before.trimEnd();
  // The path and the `[action]` tag are separated by at least two spaces.
  if (path === "" || before.length - path.length < 2) return undefined;
  const action = WRITE_ACTIONS[tag.split(/[ ,]/)[0]];
  return action === undefined ? undefined : { path, action };
}

function parseHealthcheck(value: string): ImportPlannedHealthCheck | undefined {
  if (value === "false") return { disabled: true };
  if (!value.startsWith("[")) return undefined;
  // The command prints as a JSON array; find its end past brackets inside quoted strings.
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charAt(i);
    if (escaped) {
      escaped = false;
    } else if (ch === "\\" && inString) {
      escaped = true;
    } else if (ch === '"') {
      inString = !inString;
    } else if (!inString && ch === "[") {
      depth += 1;
    } else if (!inString && ch === "]") {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return undefined;
  let command: unknown;
  try {
    command = JSON.parse(value.slice(0, end + 1));
  } catch {
    return undefined;
  }
  if (!Array.isArray(command) || !command.every((part) => typeof part === "string"))
    return undefined;
  const healthCheck: ImportPlannedHealthCheck = { command: command as string[] };
  const timing = /^\((.*)\)$/.exec(value.slice(end + 1).trim());
  if (timing?.[1]) {
    for (const part of timing[1].split(", ")) {
      const seconds = /^(interval|timeout|start period) ([0-9]+(?:\.[0-9]+)?)s$/.exec(part);
      const retries = /^retries ([0-9]+)$/.exec(part);
      if (seconds?.[1] && seconds[2]) {
        const key =
          seconds[1] === "interval"
            ? "interval"
            : seconds[1] === "timeout"
              ? "timeout"
              : "startPeriod";
        healthCheck[key] = Number(seconds[2]);
      } else if (retries?.[1]) {
        healthCheck.retries = Number(retries[1]);
      }
    }
  }
  return healthCheck;
}

function setHealth(service: ImportPlannedService, value: string): void {
  if (value.endsWith(" (assumed)")) {
    service.healthCheckPath = value.slice(0, -" (assumed)".length);
    service.healthCheckAssumed = true;
  } else {
    service.healthCheckPath = value;
  }
}

// The four-space `label:` lines a service block can carry, mapped onto the fields they fill.
// `from`, `runtime` and `env` stay in `output` only: they name inputs, not decisions.
const SERVICE_FIELDS: Record<string, (service: ImportPlannedService, value: string) => void> = {
  image: (service, value) => {
    service.image = value;
  },
  build: (service, value) => {
    service.build = parseBuild(value);
  },
  port: (service, value) => {
    const port = parsePort(value);
    if (port !== undefined) service.port = port;
  },
  proxy: (service, value) => {
    const proxy = parseProxy(value);
    if (proxy !== undefined) service.proxy = proxy;
  },
  health: (service, value) => setHealth(service, value),
  healthcheck: (service, value) => {
    const healthCheck = parseHealthcheck(value);
    if (healthCheck) service.healthCheck = healthCheck;
  },
  depends: (service, value) => {
    service.dependsOn = value.split(", ");
  },
  write: (service, value) => {
    const write = parseWrite(value);
    if (write !== undefined) service.write = write;
  },
  note: (service, value) => {
    service.notes.push(value);
  },
};

/** The `services`, `skipped` and `planned` fields of `flisk import --json`, parsed from `output`. */
export function parseImportPlan(stdout: string): ImportPlan {
  const services: ImportPlannedService[] = [];
  const skipped: ImportPlanSkip[] = [];
  const planned: string[] = [];
  const notes: string[] = [];
  const rejected: { name: string; reason: string }[] = [];
  let current: ImportPlannedService | undefined;
  let inSkips = false;

  for (const rawLine of stdout.split("\n")) {
    const line = rawLine.trimEnd();
    const service = SERVICE_HEADER.exec(line);
    const notWritten = NOT_WRITTEN.exec(line);
    const plannedFile = PLANNED_FILE.exec(line);
    if (SKIPPED_HEADER.test(line)) {
      inSkips = true;
      current = undefined;
    } else if (line.trim() === "") {
      inSkips = false;
      current = undefined;
    } else if (inSkips) {
      const skip = SKIP_LINE.exec(line);
      if (skip) {
        if (RESOLVED_ANCHORS_NOTE.test(skip[3])) {
          notes.push(`${skip[1]} [${skip[2]}]: ${skip[3]}`);
        } else {
          skipped.push({ source: skip[1], detector: skip[2], reason: skip[3] });
        }
      }
    } else if (notWritten) {
      rejected.push({ name: notWritten[1], reason: notWritten[2] });
      current = undefined;
    } else if (service) {
      current = {
        name: service[1],
        kind: service[2],
        ...(service[3] ? { dir: service[3] } : {}),
        dependsOn: [],
        notes: [],
      };
      services.push(current);
    } else if (plannedFile) {
      planned.push(plannedFile[1]);
      current = undefined;
    } else if (current) {
      const field = SERVICE_FIELD.exec(line);
      if (field) SERVICE_FIELDS[field[1]]?.(current, field[2]);
    }
  }

  for (const { name, reason } of rejected) {
    const service = services.find((candidate) => candidate.name === name);
    if (service) service.notWrittenReason = reason;
  }
  for (const service of services) {
    if (service.write && service.write.action !== "exists-kept") {
      planned.push(service.write.path);
    }
  }
  return { services, skipped, planned, ...(notes.length > 0 ? { notes } : {}) };
}
