import { relativeResourceManifest } from "../resource-relative-path.js";
export function filePath(projectRoot, resource) {
    return relativeResourceManifest(projectRoot, resource.configPath);
}
