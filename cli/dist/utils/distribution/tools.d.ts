import type { DiscoveredResource } from "../../types/index.js";
import { type Channel } from "./channels.js";
export declare function isMcpResource(resource: DiscoveredResource): boolean;
/**
 * True for infrastructure: the `database` resource type (the shared Postgres or `--framework mysql`) and
 * bring-your-own resources with an infra framework such as mysql. These are servers the project depends on,
 * not products anyone browses, so they have no listings.
 */
export declare function isInfrastructureResource(resource: DiscoveredResource): boolean;
/** True when a resource exposes an MCP server, agent surface, skills or registered tools/prompts. */
export declare function hasPluginSurface(resource: DiscoveredResource): boolean;
/** Channels that fit this resource's type, plugin/skill surface and packaging. */
export declare function channelsForResource(resource: DiscoveredResource): readonly Channel[];
/**
 * Tool and prompt names a resource registers, read from its source: registerTool("x"),
 * registerTool({ name: "x" }), server.tool("x") or mcp.tool("x") on an MCP server object, and
 * Python @mcp.tool / @mcp.tool(...) decorators. A .tool("x") call on any other object is not counted.
 */
export declare function readToolsAndPrompts(resourceDir: string, warnings?: string[]): {
    tools: string[];
    prompts: string[];
};
