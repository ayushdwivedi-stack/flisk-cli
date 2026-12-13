import type { CheckResult, DiscoveredResource } from "../../../types/index.js";
/**
 * Two resources with one appName share a Compose service name and Traefik router and service names
 * (all built from the name, none from the directory), so one of them is lost or misrouted.
 */
export declare function checkDuplicateResourceNames(projectRoot?: string, resources?: DiscoveredResource[]): CheckResult;
/**
 * Two frontends on one route (`/shop` and `/shop/` count as one, and a frontend without a basePath sits on `/<name>`):
 * which one answers depends on router order. Flisk refuses this when it creates the resource; this finds it in a project
 * edited by hand.
 */
export declare function checkDuplicateBasePaths(projectRoot?: string, resources?: DiscoveredResource[]): CheckResult;
/**
 * A frontend on `/` next to other frontends. Valid, so a warning: `/` serves every path no other route takes, and the
 * engine gives the longer base path the higher Traefik priority, so the other frontends keep their own routes.
 */
export declare function catchAllBasePathWarning(resources: DiscoveredResource[]): string | undefined;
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
export declare function checkDuplicateResourcePorts(projectRoot?: string, resources?: DiscoveredResource[]): CheckResult;
