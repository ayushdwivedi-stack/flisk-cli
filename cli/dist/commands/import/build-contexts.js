// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isPlainObject } from "../../utils/is-plain-object.js";
const defaultStat = (path) => {
    try {
        return statSync(path, { throwIfNoEntry: false });
    }
    catch {
        // An unreadable entry (permissions, a dangling link) is not a build that exists.
        return undefined;
    }
};
/**
 * The planned services whose build claim is false: the context directory is missing, or the
 * directory is there but the Dockerfile is not. A context of "." is the import directory
 * itself, so it always exists; the Dockerfile inside it is still checked.
 */
export function findMissingBuildContexts(services, dir, statFn = defaultStat) {
    const missing = [];
    for (const service of services) {
        if (!service.build)
            continue;
        const context = service.build.context;
        const dockerfile = service.build.dockerfile ?? "Dockerfile";
        const contextPath = resolve(dir, context);
        const contextStat = statFn(contextPath);
        if (!contextStat?.isDirectory()) {
            missing.push({ service: service.name, context, dockerfile, missing: "context" });
            continue;
        }
        const dockerfileStat = statFn(join(contextPath, dockerfile));
        if (!dockerfileStat?.isFile()) {
            missing.push({ service: service.name, context, dockerfile, missing: "dockerfile" });
        }
    }
    return missing;
}
const COMPOSE_FILES = [
    "compose.yaml",
    "compose.yml",
    "docker-compose.yaml",
    "docker-compose.yml",
];
/** Services in `dir`'s Compose file whose `build:` block uses `dockerfile_inline`. */
export function findInlineDockerfileServices(dir) {
    const result = new Set();
    for (const name of COMPOSE_FILES) {
        const filePath = join(dir, name);
        if (!existsSync(filePath))
            continue;
        let text;
        try {
            text = readFileSync(filePath, "utf8");
        }
        catch {
            continue;
        }
        let inServices = false;
        let servicesIndent = -1;
        let currentService = null;
        let serviceIndent = -1;
        let inBuild = false;
        let buildIndent = -1;
        for (const rawLine of text.split(/\r?\n/)) {
            const trimmed = rawLine.trim();
            if (!trimmed || trimmed.startsWith("#"))
                continue;
            const indent = rawLine.length - rawLine.trimStart().length;
            if (!inServices) {
                if (/^services\s*:$/.test(trimmed)) {
                    inServices = true;
                    servicesIndent = indent;
                }
                continue;
            }
            if (indent <= servicesIndent) {
                inServices = false;
                currentService = null;
                inBuild = false;
                continue;
            }
            if (currentService === null || indent <= serviceIndent) {
                const svcMatch = /^([A-Za-z0-9_.-]+)\s*:\s*(?:#.*)?$/.exec(trimmed);
                currentService = svcMatch ? svcMatch[1] : null;
                serviceIndent = indent;
                inBuild = false;
                buildIndent = -1;
                continue;
            }
            if (inBuild && indent <= buildIndent) {
                inBuild = false;
            }
            if (!inBuild && /^build\s*:\s*(?:#.*)?$/.test(trimmed)) {
                inBuild = true;
                buildIndent = indent;
                continue;
            }
            if (inBuild && /^dockerfile_inline\s*:/.test(trimmed)) {
                result.add(currentService);
            }
        }
        break;
    }
    return result;
}
/**
 * The missing builds as dropped coverage findings, each naming the path that is not there, so
 * the summary prints them after the plan instead of letting the importer's `with Dockerfile`
 * stand unchallenged.
 */
export function missingBuildContextFindings(services, dir, statFn = defaultStat) {
    const missing = findMissingBuildContexts(services, dir, statFn);
    const inlineServices = missing.some((e) => e.missing === "dockerfile")
        ? findInlineDockerfileServices(dir)
        : new Set();
    return missing.map((entry) => ({
        label: entry.missing === "context"
            ? `${entry.service}: build context "${entry.context}" does not exist; build is not imported`
            : inlineServices.has(entry.service)
                ? `${entry.service}: build.dockerfile_inline is not imported; extract the inline contents into a Dockerfile and reference it with build.dockerfile`
                : `${entry.service}: Dockerfile "${entry.dockerfile}" not found in build context "${entry.context}"; Dockerfile is not imported`,
        anchor: "cov-build-context",
    }));
}
const defaultReadFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null;
/**
 * Removes the dangling build fields the importer wrote for a missing build: a missing context
 * loses `buildContext` and `dockerfile` both, a present context with no Dockerfile loses only
 * `dockerfile`, so `flisk export compose` does not emit a `context:` that points at a missing
 * directory. A service the plan renamed is matched by its planned name; one that cannot be
 * matched, whose file the importer kept (`exists-kept`), or whose manifest cannot be read, is
 * left alone. Best effort throughout: a failure leaves the file as the importer wrote it.
 * Returns the paths that changed.
 */
export function syncImportedBuildContexts(services, dir, options = {}) {
    const readFile = options.readFile ?? defaultReadFile;
    const writeFile = options.writeFile ?? ((path, content) => writeFileSync(path, content, "utf-8"));
    const statFn = options.stat ?? defaultStat;
    const missing = findMissingBuildContexts(services.map((service) => ({
        name: service.name,
        kind: "service",
        ...(service.build ? { build: service.build } : {}),
        dependsOn: [],
        notes: [],
    })), dir, statFn);
    if (missing.length === 0)
        return [];
    const byService = new Map(missing.map((entry) => [entry.service, entry]));
    const repaired = [];
    for (const planned of services) {
        const entry = byService.get(planned.name);
        const writePath = planned.write?.path;
        if (!entry || !writePath)
            continue;
        // The importer kept this file as-is (`exists-kept`): it was not written by this run, so a
        // buildContext in it is the user's own mapping, not the importer's claim.
        if (planned.write?.action === "exists-kept")
            continue;
        try {
            const content = readFile(writePath);
            if (!content)
                continue;
            const manifest = JSON.parse(content);
            if (!isPlainObject(manifest))
                continue;
            const updated = { ...manifest };
            if (entry.missing === "context") {
                delete updated.buildContext;
                delete updated.dockerfile;
            }
            else {
                delete updated.dockerfile;
            }
            if (JSON.stringify(updated) === JSON.stringify(manifest))
                continue;
            writeFile(writePath, `${JSON.stringify(updated, null, 2)}\n`);
            repaired.push(writePath);
        }
        catch {
            // Best-effort post-processing; ignore unreadable files.
        }
    }
    return repaired;
}
