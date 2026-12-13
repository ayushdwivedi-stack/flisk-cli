// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
/**
 * The listing kit behind `flisk distribute kit`: plugin.json, .mcp.json, server.json and a
 * listing.md checklist written under a folder the owner reviews and submits by hand.
 */
import fs from "node:fs";
import path from "node:path";
import type { DiscoveredResource } from "../../types/index.js";
import { FliskError } from "../errors.js";
import { trimChar } from "../trim-chars.js";
import {
  CHANNELS,
  DISTRIBUTION_FILE,
  type DistributionFile,
  OPENAI_LONG_DESCRIPTION_LIMIT,
  OPENAI_NAME_LIMIT,
  OPENAI_SHORT_DESCRIPTION_LIMIT,
  PRODUCT_HUNT_DESCRIPTION_LIMIT,
  REGISTRY_DESCRIPTION_LIMIT,
  STATUS_ICONS,
  TAGLINE_LIMIT,
} from "./channels.js";
import {
  channelsForResource,
  hasPluginSurface,
  isMcpResource,
  readToolsAndPrompts,
} from "./tools.js";

export interface KitFile {
  path: string;
  content: string;
}

export interface Kit {
  resource: string;
  files: KitFile[];
  warnings: string[];
}

export const URL_PLACEHOLDER = "https://REPLACE-ME.example.com/mcp";

function healthPath(resource: DiscoveredResource): string {
  return resource.config?.healthCheckPath ?? "/health";
}

/** A listing slug: lowercase letters, digits and single dashes. */
export function slugify(name: string): string {
  return trimChar(name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), "-");
}

export function buildKit(resource: DiscoveredResource, dist: DistributionFile | null): Kit {
  const app = dist?.apps[resource.name] ?? {};
  const slug = slugify(resource.name) || "app";
  const name = app.name?.trim() || resource.name;
  const tagline = app.tagline?.trim() ?? "";
  const description = app.description?.trim() ?? "";
  const isMcp = isMcpResource(resource);
  const hasPlugin = hasPluginSurface(resource);
  const url = app.url?.trim() || URL_PLACEHOLDER;
  const version = app.version?.trim() || "0.1.0";
  const owner = dist?.owner?.trim() || "REPLACE-ME";
  const githubOwner = dist?.githubOwner?.trim() || "REPLACE-ME";
  const warnings: string[] = [];
  const { tools, prompts } = hasPlugin
    ? readToolsAndPrompts(resource.path, warnings)
    : { tools: [] as string[], prompts: [] as string[] };

  if (!tagline)
    warnings.push(`No tagline: add "tagline" for ${resource.name} in ${DISTRIBUTION_FILE}.`);
  else {
    if (tagline.length > TAGLINE_LIMIT)
      warnings.push(
        `Tagline is ${tagline.length} characters; Product Hunt and Toolradar allow ${TAGLINE_LIMIT}.`,
      );
    if (isMcp && tagline.length > OPENAI_SHORT_DESCRIPTION_LIMIT)
      warnings.push(
        `Tagline is ${tagline.length} characters; OpenAI allows ${OPENAI_SHORT_DESCRIPTION_LIMIT} for shortDescription.`,
      );
  }
  if (description.length > PRODUCT_HUNT_DESCRIPTION_LIMIT)
    warnings.push(
      `Description is ${description.length} characters; Product Hunt allows ${PRODUCT_HUNT_DESCRIPTION_LIMIT}.`,
    );
  if (isMcp && description.length > OPENAI_LONG_DESCRIPTION_LIMIT)
    warnings.push(
      `Description is ${description.length} characters; OpenAI allows ${OPENAI_LONG_DESCRIPTION_LIMIT} for longDescription.`,
    );
  if (!description)
    warnings.push(
      `No description: add "description" for ${resource.name} in ${DISTRIBUTION_FILE}.`,
    );
  if (isMcp && url === URL_PLACEHOLDER)
    warnings.push(
      `No public URL: add "url" for ${resource.name} in ${DISTRIBUTION_FILE}, or replace ${URL_PLACEHOLDER} by hand.`,
    );
  if (isMcp && url !== URL_PLACEHOLDER && !url.startsWith("https://"))
    warnings.push(`The URL ${url} is not https; every channel needs a public https URL.`);
  const registryDescription = description || tagline || name;
  if (isMcp && registryDescription.length > REGISTRY_DESCRIPTION_LIMIT)
    warnings.push(
      `server.json description is ${registryDescription.length} characters; the MCP Registry allows ${REGISTRY_DESCRIPTION_LIMIT}. It was cut.`,
    );
  if (isMcp && name.length > OPENAI_NAME_LIMIT)
    warnings.push(
      `Name is ${name.length} characters; OpenAI allows ${OPENAI_NAME_LIMIT} for displayName.`,
    );
  if (githubOwner === "REPLACE-ME" && isMcp)
    warnings.push(
      `No GitHub owner: add "githubOwner" to ${DISTRIBUTION_FILE}; the MCP Registry name is io.github.<githubOwner>/${slug}.`,
    );
  if (hasPlugin && owner === "REPLACE-ME")
    warnings.push(`No owner: add "owner" to ${DISTRIBUTION_FILE} for the plugin author.`);
  if (!hasPlugin)
    warnings.push(
      `Skipped .claude-plugin/plugin.json: ${resource.name} exposes no MCP server, skill or tool.`,
    );

  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  const files: KitFile[] = [];
  if (hasPlugin) {
    const plugin: Record<string, unknown> = {
      name: slug,
      displayName: name,
      version,
      description: description || tagline || `REPLACE-ME: say what ${name} does`,
      author: { name: owner },
      ...(app.homepage ? { homepage: app.homepage } : {}),
      ...(app.repository ? { repository: app.repository } : {}),
      license: dist?.license?.trim() || "MIT",
      keywords: [slug, ...(isMcp ? ["mcp"] : [])],
    };
    files.push({ path: ".claude-plugin/plugin.json", content: json(plugin) });
  }
  if (isMcp) {
    files.push({
      path: ".mcp.json",
      content: json({ mcpServers: { [slug]: { type: "http", url } } }),
    });
    files.push({
      path: "server.json",
      content: json({
        $schema: "https://static.modelcontextprotocol.io/schemas/2025-09-29/server.schema.json",
        name: `io.github.${githubOwner}/${slug}`,
        description: registryDescription.slice(0, REGISTRY_DESCRIPTION_LIMIT),
        version,
        ...(app.repository ? { repository: { url: app.repository, source: "github" } } : {}),
        remotes: [{ type: "streamable-http", url }],
      }),
    });
  }

  const bullets = (items: string[], empty: string) =>
    items.length > 0 ? items.map((i) => `- ${i}`).join("\n") : `- ${empty}`;
  const applicableIds = new Set(channelsForResource(resource).map((c) => c.id));
  const resourceTypeLabel = resource.config?.appType ?? "unknown";
  const channelSection = CHANNELS.map((channel) => {
    const entry = app.channels?.[channel.id];
    const isExplicitNa = entry?.status === "n/a";
    const applies = isExplicitNa ? false : applicableIds.has(channel.id) || entry !== undefined;
    const status = entry?.status ?? (applies ? "todo" : "n/a");
    const notApplicableReason = isExplicitNa
      ? `- Marked n/a in ${DISTRIBUTION_FILE}.`
      : channel.isMcpOnly
        ? "- Not for this resource: it lists MCP servers only."
        : `- Not for this resource type (${resourceTypeLabel}).`;
    return [
      `### ${STATUS_ICONS[status]} ${channel.name}`,
      "",
      ...(applies ? [`How to submit: ${channel.submit}`, ""] : []),
      ...(applies ? channel.limits.map((l) => `- [ ] ${l}`) : [notApplicableReason]),
      ...(entry?.url ? [`- Link: ${entry.url}`] : []),
    ].join("\n");
  }).join("\n\n");

  const listing = [
    `# ${name}`,
    "",
    "This kit was written by `flisk distribute kit`. Nothing was submitted; fill in the gaps and submit each listing by hand.",
    "",
    "## Name",
    "",
    name,
    "",
    `## Tagline (at most ${TAGLINE_LIMIT} characters)`,
    "",
    tagline
      ? `${tagline} (${tagline.length} characters)`
      : "REPLACE-ME: one line people would type to find it.",
    "",
    "## Description",
    "",
    description || "REPLACE-ME: what it does, for whom, in two or three plain sentences.",
    "",
    "## Best for",
    "",
    bullets(app.bestFor ?? [], "REPLACE-ME: who gets the most out of it"),
    "",
    "## Tools",
    "",
    bullets(
      tools.map((t) => `\`${t}\``),
      hasPlugin ? "None found in the source; list them by hand." : "Not an MCP resource.",
    ),
    "",
    "## Prompts",
    "",
    bullets(
      prompts.map((p) => `\`${p}\``),
      hasPlugin ? "None found in the source; list them by hand." : "Not an MCP resource.",
    ),
    "",
    "## Reviewer notes",
    "",
    app.reviewerNotes?.trim() ||
      "REPLACE-ME: how a reviewer tries it (no account needed?), what it stores, and who to contact.",
    "",
    ...(isMcp
      ? ["## Server", "", `- URL: ${url}`, `- Health check: ${healthPath(resource)}`, ""]
      : []),
    "## Warnings",
    "",
    bullets(warnings, "None."),
    "",
    "## Channels",
    "",
    channelSection,
    "",
  ].join("\n");
  files.push({ path: "listing.md", content: listing });
  return { resource: resource.name, files, warnings };
}

/** Writes the kit under outDir. Refuses when any file exists, unless isForced. Returns the written paths. */
export function writeKit(kit: Kit, outDir: string, isForced: boolean): string[] {
  const targets = kit.files.map((f) => path.join(outDir, f.path));
  const existing = targets.filter((t) => fs.existsSync(t));
  if (existing.length > 0 && !isForced) {
    throw new FliskError(`The kit already exists: ${existing.join(", ")}`, [
      "Run again with --force to overwrite it",
      "Or pick another folder with --out <dir>",
    ]);
  }
  kit.files.forEach((file, i) => {
    const target = targets[i] as string;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  });
  return targets;
}
