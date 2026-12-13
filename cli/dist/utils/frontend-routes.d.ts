import type { DiscoveredResource } from "../types/index.js";
/** The route that serves every path no other route takes. */
export declare const CATCH_ALL_BASE_PATH = "/";
/** `/shop/` and `/shop` are one route; `/` stays `/`. */
export declare function normalizeBasePath(value: string): string;
/** The manifest fields the shared route reads, from a discovered resource's config or a `service.json` being written. */
type RouteManifest = {
    appType?: unknown;
    type?: unknown;
    basePath?: unknown;
    command?: unknown;
    [key: string]: unknown;
};
/**
 * The public route a frontend manifest is served under: its `basePath`, or `/<name>` when it has none (the engine's
 * get_frontend_base_path). Undefined for a manifest that is not a frontend on the shared router: a local-process frontend
 * (one with a `command`) is served at its own `http://localhost:<port>`, so it shares no route with anything.
 */
export declare function frontendRouteOfConfig(config: RouteManifest | undefined, name: string): string | undefined;
/**
 * The public route a frontend is served under: its `basePath`, or its name when it has none (the engine's
 * get_frontend_base_path). Undefined for a resource that is not a frontend on the shared router: a local-process frontend
 * (one with a `command`) is served at its own `http://localhost:<port>`, so it shares no route with anything.
 */
export declare function frontendRoute(resource: DiscoveredResource): string | undefined;
/** Frontends sharing one route, keyed by route, in discovery order. Routes held by a single frontend are left out. */
export declare function duplicateFrontendRoutes(resources: DiscoveredResource[]): Map<string, DiscoveredResource[]>;
/** The frontends other than the one in `selfPath` that serve `basePath`, already normalized. */
export declare function frontendsOnRoute(basePath: string, resources: DiscoveredResource[], selfPath: string): DiscoveredResource[];
/** The frontends on the shared router other than the one in `selfPath`. */
export declare function otherFrontends(resources: DiscoveredResource[], selfPath: string): DiscoveredResource[];
/** A route for `name` that no frontend in `resources` serves: `/<base>-2`, `/<base>-3`, ... (`/<name>` first for the catch-all). */
export declare function suggestFreeBasePath(basePath: string, name: string, resources: DiscoveredResource[]): string;
/** A resource's service.json, relative to the project root, as printed in messages. */
export declare function manifestLocation(projectRoot: string, resource: DiscoveredResource): string;
export {};
