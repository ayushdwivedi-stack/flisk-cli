// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import type { DiscoveredResource } from "../../types/index.js";
import { relativeResourceManifest } from "../resource-relative-path.js";

export function filePath(projectRoot: string, resource: DiscoveredResource): string {
  return relativeResourceManifest(projectRoot, resource.configPath);
}
