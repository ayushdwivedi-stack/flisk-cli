// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { relative, resolve } from "node:path";
import type { DiscoveredResource } from "../types/index.js";
import { declaresCommand } from "./native-service.js";

/** The route that serves every path no other route takes. */
export const CATCH_ALL_BASE_PATH = "/";

/** `/shop/` and `/shop` are one route; `/` stays `/`. */
export function normalizeBasePath(value: string): string {
  // Trim the trailing slashes without a regex: `/\/+$/` is flagged for super-linear backtracking.
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  const trimmed = value.slice(0, end);
  return trimmed === "" ? CATCH_ALL_BASE_PATH : trimmed;
}

/** The manifest fields the shared route reads, from a discovered resource's config or a `service.json` being written. */
type RouteManifest = {
  appType?: unknown;
  type?: unknown;
  basePath?: unknown;
  command?: unknown;
  [key: string]: unknown;
};

/** `appType`, or its legacy `type` spelling: the same fallback every manifest reader uses. */
function manifestAppType(config: RouteManifest | undefined): string | undefined {
  if (!config) return undefined;
  if (typeof config.appType === "string" && config.appType) return config.appType;
  return typeof config.type === "string" && config.type ? config.type : undefined;
}

/**
 * The public route a frontend manifest is served under: its `basePath`, or `/<name>` when it has none (the engine's
 * get_frontend_base_path). Undefined for a manifest that is not a frontend on the shared router: a local-process frontend
 * (one with a `command`) is served at its own `http://localhost:<port>`, so it shares no route with anything.
 */
export function frontendRouteOfConfig(
  config: RouteManifest | undefined,
  name: string,
): string | undefined {
  if (manifestAppType(config) !== "frontend" || declaresCommand(config)) return undefined;
  const basePath = config?.basePath;
  if (typeof basePath === "string" && basePath !== "") {
    return normalizeBasePath(basePath.startsWith("/") ? basePath : `/${basePath}`);
  }
  return `/${name}`;
}

/**
 * The public route a frontend is served under: its `basePath`, or its name when it has none (the engine's
 * get_frontend_base_path). Undefined for a resource that is not a frontend on the shared router: a local-process frontend
 * (one with a `command`) is served at its own `http://localhost:<port>`, so it shares no route with anything.
 */
export function frontendRoute(resource: DiscoveredResource): string | undefined {
  return frontendRouteOfConfig(resource.config, resource.name);
}

/** Frontends sharing one route, keyed by route, in discovery order. Routes held by a single frontend are left out. */
export function duplicateFrontendRoutes(
  resources: DiscoveredResource[],
): Map<string, DiscoveredResource[]> {
  const byRoute = new Map<string, DiscoveredResource[]>();
  for (const resource of resources) {
    const route = frontendRoute(resource);
    if (route === undefined) continue;
    byRoute.set(route, [...(byRoute.get(route) ?? []), resource]);
  }
  return new Map([...byRoute].filter(([, items]) => items.length > 1));
}

/** True when `resource` lives in the folder `selfPath`: the resource being registered is not its own conflict, whatever name its manifest holds. */
function isSelf(resource: DiscoveredResource, selfPath: string): boolean {
  return resolve(resource.path) === selfPath;
}

/** The frontends other than the one in `selfPath` that serve `basePath`, already normalized. */
export function frontendsOnRoute(
  basePath: string,
  resources: DiscoveredResource[],
  selfPath: string,
): DiscoveredResource[] {
  return resources.filter(
    (resource) => !isSelf(resource, selfPath) && frontendRoute(resource) === basePath,
  );
}

/** The frontends on the shared router other than the one in `selfPath`. */
export function otherFrontends(
  resources: DiscoveredResource[],
  selfPath: string,
): DiscoveredResource[] {
  return resources.filter(
    (resource) => !isSelf(resource, selfPath) && frontendRoute(resource) !== undefined,
  );
}

/** A route for `name` that no frontend in `resources` serves: `/<base>-2`, `/<base>-3`, ... (`/<name>` first for the catch-all). */
export function suggestFreeBasePath(
  basePath: string,
  name: string,
  resources: DiscoveredResource[],
): string {
  const taken = new Set(resources.map(frontendRoute));
  const root = basePath === CATCH_ALL_BASE_PATH ? `/${name}` : basePath;
  if (basePath === CATCH_ALL_BASE_PATH && !taken.has(root)) return root;
  for (let n = 2; ; n++) {
    const candidate = `${root}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** A resource's service.json, relative to the project root, as printed in messages. */
export function manifestLocation(projectRoot: string, resource: DiscoveredResource): string {
  return relative(projectRoot, resource.path) || resource.path;
}
