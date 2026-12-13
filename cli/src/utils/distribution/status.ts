// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
/**
 * The channel grid behind `flisk distribute status`: one row per channel, one column per app,
 * each cell the status icon for that listing.
 */
import type { DiscoveredResource } from "../../types/index.js";
import {
  CHANNEL_STATUSES,
  CHANNELS,
  type ChannelEntry,
  type ChannelStatus,
  type DistributionFile,
  STATUS_ICONS,
} from "./channels.js";
import { channelsForResource, isInfrastructureResource } from "./tools.js";

export interface StatusGrid {
  apps: string[];
  channels: { id: string; name: string; cells: Record<string, ChannelEntry> }[];
}

export function buildStatusGrid(
  dist: DistributionFile,
  resources?: DiscoveredResource[],
): StatusGrid {
  const apps = Object.keys(dist.apps).sort((a, b) => a.localeCompare(b));
  const applicableByApp = new Map<string, Set<string>>();
  // Infrastructure has no listings, so its column is n/a even when an older distribution.json holds entries for it.
  const infraApps = new Set<string>();
  for (const resource of resources ?? []) {
    applicableByApp.set(resource.name, new Set(channelsForResource(resource).map((c) => c.id)));
    if (isInfrastructureResource(resource)) infraApps.add(resource.name);
  }
  const extraIds = [
    ...new Set(Object.values(dist.apps).flatMap((app) => Object.keys(app.channels ?? {}))),
  ]
    .filter((id) => !CHANNELS.some((c) => c.id === id))
    .sort((a, b) => a.localeCompare(b));
  const channelList = [
    ...CHANNELS.map((c) => ({ id: c.id, name: c.name })),
    ...extraIds.map((id) => ({ id, name: id })),
  ];
  return {
    apps,
    channels: channelList.map((channel) => ({
      ...channel,
      cells: Object.fromEntries(
        apps.map((app) => {
          if (infraApps.has(app)) return [app, { status: "n/a" } as ChannelEntry];
          const explicit = dist.apps[app]?.channels?.[channel.id];
          if (explicit) return [app, explicit];
          const applicable = applicableByApp.get(app);
          const status: ChannelStatus = applicable && !applicable.has(channel.id) ? "n/a" : "todo";
          return [app, { status } as ChannelEntry];
        }),
      ),
    })),
  };
}

export function formatStatusGrid(grid: StatusGrid): string {
  const legend = CHANNEL_STATUSES.map((s) => `${STATUS_ICONS[s]} ${s}`).join(" · ");
  const header = ["Channel", ...grid.apps];
  const rows = grid.channels.map((c) => [
    c.name,
    ...grid.apps.map((app) => STATUS_ICONS[(c.cells[app] as ChannelEntry).status]),
  ]);
  const lines = [
    legend,
    "",
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
  ];
  for (const r of rows) lines.push(`| ${r.join(" | ")} |`);
  return lines.join("\n");
}
