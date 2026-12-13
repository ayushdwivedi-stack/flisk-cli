// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import type { CheckResult, DiscoveredResource } from "../../../types/index.js";
import { BRING_YOUR_OWN_TYPE } from "../../constants.js";
import { formatCount } from "../../formatting.js";
import {
  CATCH_ALL_BASE_PATH,
  duplicateFrontendRoutes,
  frontendRoute,
} from "../../frontend-routes.js";
import { isNativeContainerService } from "../../native-container.js";
import { isNativeProject, isNativeService } from "../../native-service.js";
import { findProjectRoot } from "../../paths.js";
import { isApiServiceType } from "../../resource-kind.js";
import { relativeResourceManifest } from "../../resource-relative-path.js";
import { discoverResourcesFromRoot } from "../../services.js";

/**
 * Two resources with one appName share a Compose service name and Traefik router and service names
 * (all built from the name, none from the directory), so one of them is lost or misrouted.
 */
export function checkDuplicateResourceNames(
  projectRoot = findProjectRoot() ?? process.cwd(),
  resources: DiscoveredResource[] = discoverResourcesFromRoot(projectRoot),
): CheckResult {
  const byName = new Map<string, string[]>();
  for (const resource of resources) {
    const paths = byName.get(resource.name) ?? [];
    paths.push(relativeResourceManifest(projectRoot, resource.configPath));
    byName.set(resource.name, paths);
  }
  const duplicates = [...byName].filter(([, paths]) => paths.length > 1);

  if (duplicates.length === 0) {
    return {
      name: "Duplicate resource names",
      didPass: true,
      message: "Every resource has a unique appName",
    };
  }
  const lines = duplicates.map(([name, paths]) => `"${name}" in ${paths.join(" and ")}`);
  return {
    name: "Duplicate resource names",
    didPass: false,
    message: `${formatCount(duplicates.length, "appName")} used by more than one resource:\n    ${lines.join("\n    ")}`,
    fix: 'Give each resource its own "appName" in its service.json. The name becomes the Compose service and the Traefik router, so two resources with one name collide',
  };
}

/**
 * Two frontends on one route (`/shop` and `/shop/` count as one, and a frontend without a basePath sits on `/<name>`):
 * which one answers depends on router order. Flisk refuses this when it creates the resource; this finds it in a project
 * edited by hand.
 */
export function checkDuplicateBasePaths(
  projectRoot = findProjectRoot() ?? process.cwd(),
  resources: DiscoveredResource[] = discoverResourcesFromRoot(projectRoot),
): CheckResult {
  const duplicates = [...duplicateFrontendRoutes(resources)];
  if (duplicates.length === 0) {
    return {
      name: "Duplicate frontend base paths",
      didPass: true,
      message: "Every frontend has its own base path",
    };
  }
  const lines = duplicates.map(
    ([route, items]) =>
      `${route}: ${items
        .map((r) => r.name)
        .sort((a, b) => a.localeCompare(b))
        .join(", ")}`,
  );
  return {
    name: "Duplicate frontend base paths",
    didPass: false,
    message: `${formatCount(duplicates.length, "base path")} used by more than one frontend:\n    ${lines.join("\n    ")}`,
    fix: 'Give each frontend its own "basePath" in its service.json (for example /shop-2); with two on one route, which one answers depends on router order',
  };
}

/**
 * A frontend on `/` next to other frontends. Valid, so a warning: `/` serves every path no other route takes, and the
 * engine gives the longer base path the higher Traefik priority, so the other frontends keep their own routes.
 */
export function catchAllBasePathWarning(resources: DiscoveredResource[]): string | undefined {
  const catchAll = resources.filter((r) => frontendRoute(r) === CATCH_ALL_BASE_PATH);
  const others = resources.filter(
    (r) => frontendRoute(r) !== undefined && frontendRoute(r) !== CATCH_ALL_BASE_PATH,
  );
  if (catchAll.length === 0 || others.length === 0) return undefined;
  return `${catchAll.map((r) => r.name).join(", ")} uses the catch-all base path "/": it serves every path not taken by another route (a longer base path wins), including a path meant for ${others.map((r) => r.name).join(", ")} that is mistyped or not routed`;
}

/** A resource that gets a Traefik route to its own `port`: a backend, an mcp server, an agent, or a bring-your-own resource that is not opted out. */
function isRoutedToPort(resource: DiscoveredResource): boolean {
  const appType = resource.config?.appType;
  if (isApiServiceType(appType)) return true;
  return appType === BRING_YOUR_OWN_TYPE && resource.config?.exposeViaProxy !== false;
}

/**
 * Two routed resources on one `port`. This is a warning, not a failure: the engine publishes no service
 * port on the host and gives each resource its own container, which Traefik reaches as <container>:<port>,
 * so two containers can listen on 4000 at once. The pair still confuses the checks and URLs that identify
 * a backend by its port, and usually means a copied service.json.
 *
 * A local-process (native) run is different: a service with a `command` binds its port on the host, and a
 * ready-made image service is published at 127.0.0.1:<port> next to it, so two of those on one port is the
 * failure `flisk up` refuses — a hard failure here too, not a warning. In a container project an image
 * service keeps its port inside its own container, so it is not counted (#579).
 */
export function checkDuplicateResourcePorts(
  projectRoot = findProjectRoot() ?? process.cwd(),
  resources: DiscoveredResource[] = discoverResourcesFromRoot(projectRoot),
): CheckResult {
  const nativeProject = isNativeProject(resources);
  const bindsHostPort = (resource: DiscoveredResource): boolean =>
    isNativeService(resource) || (nativeProject && isNativeContainerService(resource));
  const byPort = new Map<number, DiscoveredResource[]>();
  for (const resource of resources) {
    const port = resource.config?.port;
    // A bring-your-own port is the port inside its own container, so two Postgres images on 5432 do not collide.
    // A local-process service binds its own host port whatever its type, so a frontend counts here too.
    // In a native project a ready-made image service is published on the host port too, so it counts (#579).
    if (typeof port !== "number" || !(isRoutedToPort(resource) || bindsHostPort(resource))) {
      continue;
    }
    // Bring-your-own stays excluded except as a native image container, whose port is published on the host.
    if (
      resource.config?.appType === BRING_YOUR_OWN_TYPE &&
      !(nativeProject && isNativeContainerService(resource))
    ) {
      continue;
    }
    const items = byPort.get(port) ?? [];
    items.push(resource);
    byPort.set(port, items);
  }
  // A container frontend is not routed to its port, so it only collides with another local-process service.
  const shared = [...byPort].filter(
    ([, items]) =>
      items.filter(isRoutedToPort).length > 1 || items.filter(bindsHostPort).length > 1,
  );

  if (shared.length === 0) {
    return {
      name: "Duplicate resource ports",
      didPass: true,
      message: "No two routed resources use the same port",
    };
  }
  const lines = shared.map(
    ([port, items]) => `port ${port}: ${items.map((r) => r.name).join(", ")}`,
  );
  const hasHostCollision = shared.some(([, items]) => items.filter(bindsHostPort).length > 1);
  if (hasHostCollision) {
    const hasNativeContainer = shared.some(
      ([, items]) =>
        items.filter(bindsHostPort).length > 1 &&
        items.some((r) => nativeProject && isNativeContainerService(r)),
    );
    return {
      name: "Duplicate resource ports",
      didPass: false,
      isWarning: false,
      message: `${formatCount(shared.length, "port")} used by more than one ${hasNativeContainer ? "service" : "routed resource"}:\n    ${lines.join("\n    ")}`,
      fix: hasNativeContainer
        ? 'Two services in a local-process run cannot use the same host port: a local service binds it and a ready-made image container is published at 127.0.0.1:<port>. Give each service a distinct "port" value in its service.json (flisk resource assigns free ones)'
        : 'Two local-process services cannot bind the same host port. Give each service a distinct "port" value in its service.json (flisk resource assigns free ones)',
    };
  }
  return {
    name: "Duplicate resource ports",
    didPass: false,
    isWarning: true,
    message: `${formatCount(shared.length, "port")} used by more than one routed resource:\n    ${lines.join("\n    ")}`,
    fix: 'Usually a copied service.json. Each container can listen on the same port, but pick distinct "port" values (flisk resource assigns free ones) so URLs like http://<resource>:<port> and localhost checks stay unambiguous',
  };
}
