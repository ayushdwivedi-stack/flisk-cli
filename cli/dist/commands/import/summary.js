// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { missingBuildContextFindings } from "./build-contexts.js";
import { parseImportPlan } from "./plan.js";
import { parseComposePortRanges } from "./port-ranges.js";
const COVERAGE_DOC = "docs/project/ADOPTER-COVERAGE.md";
const COVERAGE_DOC_URL = `https://github.com/flisk-sh/flisk-cli/blob/main/${COVERAGE_DOC}`;
const TABLE_ANCHOR = "compose-features";
// The coverage rows a finding can link to by name; anything else links to the table itself.
const FEATURE_ANCHORS = [
    [/container_name/, "cov-container-name"],
    [/deploy\.resources\.reservations/, "cov-deploy-resources-reservations"],
    [/^restart not set for /, "cov-no-restart"],
    [/host port ranges are not supported/, "cov-port-ranges"],
    [/build context .* does not exist|Dockerfile .* not found in build context/, "cov-build-context"],
    [/depends_on condition /, "cov-depends-on-condition"],
    [/^top-level name /, "cov-top-level-name"],
    [/^profiles for /, "cov-profiles"],
    [/^include is not supported/, "cov-include"],
    [/^build\.target /, "cov-build-target"],
    [/^build\.args /, "cov-build-args"],
    [
        /env interpolation default for |reads bare \$.* from the project \.env/,
        "cov-env-interpolation",
    ],
    [/build\.cache_from/, "cov-build-cache-from"],
    [/it is outside the project\b/, "cov-outside-project"],
];
/** The anchor for the coverage row a plan line belongs to. */
function anchorFor(text) {
    return FEATURE_ANCHORS.find(([pattern]) => pattern.test(text))?.[1] ?? TABLE_ANCHOR;
}
// A feature Flisk kept approximately: it renamed, assigned, assumed or substituted something.
const APPROXIMATED = [
    /^renamed from /,
    /^port \d+ assigned:/,
    / is assumed:/,
    / keeps the Compose name,/,
    / is kept as Compose wrote it;/,
    / reads its path from /,
];
// A feature that was not carried over at all.
const DROPPED = [
    / is dropped:/,
    / is not carried over/,
    / is not translated/,
    /keys not translated:/,
    / not written:/,
    / is not written:/,
    /; not used\b/,
    /; not mounted\b/,
    / is not kept as /,
    / is not imported\b/,
    / not understood and ignored/,
];
/**
 * Which bucket a plan line falls into, or null when it only informs. "By design" wins over
 * "dropped" for lines that describe a deliberate difference (an outside-the-project file is
 * skipped on purpose even though it is "not written"), matching the coverage table's status.
 */
function categoryOf(text) {
    if (/^restart not set for /.test(text))
        return "byDesign";
    if (/it is outside the project\b/.test(text))
        return "byDesign";
    if (APPROXIMATED.some((pattern) => pattern.test(text)))
        return "approximated";
    if (DROPPED.some((pattern) => pattern.test(text)))
        return "dropped";
    return null;
}
const SERVICE_HEADER = /^ {2}(\S+)\s+\((?:service|job)\b/;
const NOTE_LINE = /^\s+note:\s+(\S.*)$/;
const REJECTED_LINE = /^ {2}not written: (.*?): (.*)$/;
const SKIPPED_HEADER = /^Skipped \/ not fully imported:\s*$/;
const SCAN_NOTES_HEADER = /^Scan notes:\s*$/;
// A skip line is "<indent><name> [<tag>]: <text>". The indented head and the tag are matched
// separately and the tag from the right: a ".*" between overlapping sets is what made the old
// single expression super-linear (typescript:S8786).
const SKIP_HEAD = /^ {2}\S/;
const SKIP_TAG = /\[[^\][]+\]:/g;
const READ_ONLY_LINE = /^Read only: (.+?)\. Lines below/m;
/**
 * Reads the importer's printed plan into the summary: the per-service `note:` lines and the
 * "Skipped / not fully imported:" lines, bucketed as dropped, approximated or by design. Scan
 * notes and purely informational lines (port publication, env hints) are left out.
 */
export function importCoverage(importerStdout) {
    const coverage = { dropped: [], approximated: [], byDesign: [] };
    const seen = new Set();
    const add = (category, label, anchor) => {
        const key = `${category}|${label}`;
        if (seen.has(key))
            return;
        seen.add(key);
        coverage[category].push({ label, anchor });
    };
    let service = "";
    let inSkips = false;
    for (const rawLine of importerStdout.split("\n")) {
        const line = rawLine.trimEnd();
        if (!line.trim()) {
            inSkips = false;
            continue;
        }
        const header = SERVICE_HEADER.exec(line);
        if (header) {
            service = header[1];
            continue;
        }
        if (SKIPPED_HEADER.test(line)) {
            inSkips = true;
            continue;
        }
        if (SCAN_NOTES_HEADER.test(line)) {
            inSkips = false;
            continue;
        }
        const note = NOTE_LINE.exec(line);
        if (note) {
            const category = categoryOf(note[1]);
            if (category) {
                add(category, service ? `${service}: ${note[1]}` : note[1], anchorFor(note[1]));
            }
            continue;
        }
        const rejected = REJECTED_LINE.exec(line);
        if (rejected) {
            add("dropped", `service "${rejected[1]}" not written: ${rejected[2]}`, TABLE_ANCHOR);
            continue;
        }
        if (!inSkips || !SKIP_HEAD.test(line))
            continue;
        // The tag the text belongs to is the last "[tag]:" on the line, which is what the greedy
        // ".*\[" the old expression used picked out as well.
        let tag = null;
        for (const m of line.matchAll(SKIP_TAG)) {
            if (m.index > 2)
                tag = m;
        }
        if (!tag)
            continue;
        const text = line.slice(tag.index + tag[0].length).trimStart();
        const category = categoryOf(text);
        if (category)
            add(category, text, anchorFor(text));
    }
    return coverage;
}
/** The files the importer says it read, from the plan's "Read only: a, b." line. */
export function importedFiles(importerStdout) {
    const match = READ_ONLY_LINE.exec(importerStdout);
    return match ? match[1].split(/,\s*/).map((file) => file.trim()) : [];
}
// A `networks:` key and the entries directly under it; deeper keys (aliases, addresses)
// belong to the entry, not to the list, so only the first indent level below is read.
const NETWORKS_LINE = /^(\s*)networks\s*:(.*)$/;
const NETWORK_ENTRY = /^\s*-\s*([A-Za-z0-9_.-]+)\s*$|^\s*([A-Za-z0-9_.-]+)\s*:/;
function stripYamlComment(line) {
    if (/^\s*#/.test(line))
        return "";
    // The comment starts at the first '#' directly behind whitespace; trimEnd drops the run of
    // whitespace in front of it, matching what the old \s+#.*$ replace did (typescript:S8786).
    const comment = line.search(/\s#/);
    return comment < 0 ? line : line.slice(0, comment).trimEnd();
}
/**
 * The custom networks a Compose file declares: children of the top-level `networks:` map and
 * the names a service `networks:` entry gives. `default` is Compose's own, so it never counts.
 * The importer collapses these to the one Flisk network without a note, so the summary reads
 * the file itself (#3108).
 */
export function customNetworkNames(composeText) {
    const names = new Set();
    const lines = composeText.split("\n");
    for (let i = 0; i < lines.length; i++) {
        const line = stripYamlComment(lines[i]);
        const match = NETWORKS_LINE.exec(line);
        if (!match)
            continue;
        const inline = match[2].trim();
        if (inline.startsWith("[")) {
            for (const name of inline.replace(/[[\]]/g, "").split(",")) {
                if (name.trim())
                    names.add(name.trim());
            }
            continue;
        }
        if (inline && inline !== "{}")
            continue;
        const parentIndent = match[1].length;
        let entryIndent = -1;
        for (let j = i + 1; j < lines.length; j++) {
            const child = stripYamlComment(lines[j]);
            if (!child.trim())
                continue;
            const indent = child.length - child.trimStart().length;
            if (indent <= parentIndent)
                break;
            if (entryIndent === -1)
                entryIndent = indent;
            if (indent !== entryIndent)
                continue;
            const entry = NETWORK_ENTRY.exec(child);
            const name = entry?.[1] ?? entry?.[2];
            if (name)
                names.add(name);
        }
    }
    names.delete("default");
    return [...names].sort((a, b) => a.localeCompare(b));
}
/** The `networks` approximation the importer leaves unreported, read from the Compose file. */
export function networksFinding(dir, files, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    for (const file of files) {
        const names = customNetworkNames(readFile(join(dir, file)) ?? "");
        if (names.length > 0) {
            return {
                label: `custom networks "${names.join('", "')}" run as the default Flisk network`,
                anchor: "cov-networks",
            };
        }
    }
    return null;
}
/**
 * The full summary: the plan's findings plus the `networks` approximation the importer does
 * not name. `dir` is the directory argument given to `flisk import`; without it (or when the
 * Compose files cannot be read) the summary reports the plan alone.
 */
export function importCoverageSummary(importerStdout, options = {}) {
    const coverage = importCoverage(importerStdout);
    if (!options.dir)
        return coverage;
    const files = importedFiles(importerStdout);
    const finding = networksFinding(options.dir, files, options.readFile);
    if (finding)
        coverage.approximated.unshift(finding);
    coverage.dropped.push(...portRangeFindings(options.dir, files, options.readFile));
    coverage.dropped.push(...envFileFindings(options.dir, files, options.readFile));
    coverage.approximated.push(...dependsOnConditionFindings(options.dir, files, options.readFile));
    const buildTargetAndArgs = buildTargetAndArgsFindings(options.dir, files, options.readFile);
    const envFindings = envInterpolationFindings(options.dir, files, options.readFile);
    coverage.dropped.push(...missingBuildContextFindings(parseImportPlan(importerStdout).services, options.dir), ...untranslatedContainerKeyFindings(options.dir, files, importerStdout, options.readFile), ...composeStructureFindings(options.dir, files, importerStdout, options.readFile), ...buildTargetAndArgs.dropped, ...envFindings.dropped, ...buildCacheFromFindings(options.dir, files, options.readFile), ...serviceSecretsConfigsFindings(options.dir, files, options.readFile));
    coverage.byDesign.push(...buildTargetAndArgs.byDesign);
    coverage.approximated.push(...envFindings.approximated);
    return coverage;
}
/**
 * The Compose port ranges (#156) a file declares, each as a dropped finding: the importer
 * rewrites the range to a single 127.0.0.1 port with no skip line, so the summary names it with
 * the skip text the importer would have printed. Read from the Compose file like the networks
 * finding, because the plan never mentions the range.
 */
export function portRangeFindings(dir, files, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const findings = [];
    const seen = new Set();
    for (const file of files) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        for (const range of parseComposePortRanges(text)) {
            const label = `${range.service}: ports "${range.raw}": host port ranges are not supported; ` +
                "publish one port or edit service.json";
            if (seen.has(label))
                continue;
            seen.add(label);
            findings.push({ label, anchor: "cov-port-ranges" });
        }
    }
    return findings;
}
const SERVICES_KEY = /^services\s*:/;
const SERVICE_KEY = /^\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_.-]+))\s*:/;
const UNTRANSLATED_CONTAINER_KEYS = [
    "extra_hosts",
    "init",
    "read_only",
    "security_opt",
    "shm_size",
    "stop_grace_period",
    "tmpfs",
];
/**
 * Reports Compose container/runtime keys (`extra_hosts`, `init`, `shm_size`, `stop_grace_period`, `read_only`, `tmpfs`, `security_opt`)
 * when `flisk-import` neither translated nor listed them in `keys not translated:` (#629, #637).
 */
export function untranslatedContainerKeyFindings(dir, files, importerStdout, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const findings = [];
    const seen = new Set();
    for (const file of files) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        const keysByService = new Map();
        let inServices = false;
        let serviceIndent = -1;
        let fieldIndent = -1;
        let service = "";
        for (const rawLine of text.split("\n")) {
            const line = stripYamlComment(rawLine).trimEnd();
            if (!line.trim())
                continue;
            const indent = line.length - line.trimStart().length;
            if (indent === 0) {
                inServices = SERVICES_KEY.test(line);
                serviceIndent = -1;
                fieldIndent = -1;
                service = "";
                continue;
            }
            if (!inServices)
                continue;
            if (serviceIndent === -1)
                serviceIndent = indent;
            if (indent === serviceIndent) {
                const key = SERVICE_KEY.exec(line);
                service = key ? (key[1] ?? key[2] ?? key[3] ?? "") : "";
                fieldIndent = -1;
                continue;
            }
            if (!service)
                continue;
            if (fieldIndent === -1)
                fieldIndent = indent;
            if (indent !== fieldIndent)
                continue;
            const keyMatch = SERVICE_KEY.exec(line);
            const keyName = keyMatch ? (keyMatch[1] ?? keyMatch[2] ?? keyMatch[3] ?? "") : "";
            if (UNTRANSLATED_CONTAINER_KEYS.includes(keyName) &&
                !new RegExp(`service "${service.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}" keys not translated:[^\\n]*\\b${keyName}\\b`).test(importerStdout)) {
                const set = keysByService.get(service) ?? new Set();
                set.add(keyName);
                keysByService.set(service, set);
            }
        }
        for (const [svc, keys] of keysByService) {
            const sorted = [...keys].sort((a, b) => a.localeCompare(b));
            const label = `service "${svc}" keys not translated: ${sorted.join(", ")}`;
            if (!seen.has(label)) {
                seen.add(label);
                findings.push({ label, anchor: TABLE_ANCHOR });
            }
        }
    }
    return findings;
}
const DEPENDS_ON_FIELD = /^\s*depends_on\s*:\s*(.*)$/;
const CONDITION_FIELD = /^\s*condition\s*:\s*(.*)$/;
/** Reports `depends_on` conditions like `service_completed_successfully` that Flisk downgrades (#606). */
export function dependsOnConditionFindings(dir, files, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const findings = [];
    const seen = new Set();
    for (const file of files) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        let inServices = false;
        let serviceIndent = -1;
        let fieldIndent = -1;
        let dependsIndent = -1;
        let depIndent = -1;
        let service = "";
        let dep = "";
        for (const rawLine of text.split("\n")) {
            const line = stripYamlComment(rawLine).trimEnd();
            if (!line.trim())
                continue;
            const indent = line.length - line.trimStart().length;
            if (indent === 0) {
                inServices = SERVICES_KEY.test(line);
                serviceIndent = -1;
                fieldIndent = -1;
                dependsIndent = -1;
                depIndent = -1;
                service = "";
                dep = "";
                continue;
            }
            if (!inServices)
                continue;
            if (serviceIndent === -1)
                serviceIndent = indent;
            if (indent === serviceIndent) {
                const key = SERVICE_KEY.exec(line);
                service = key ? (key[1] ?? key[2] ?? key[3] ?? "") : "";
                fieldIndent = -1;
                dependsIndent = -1;
                depIndent = -1;
                dep = "";
                continue;
            }
            if (!service)
                continue;
            if (fieldIndent === -1)
                fieldIndent = indent;
            if (indent === fieldIndent) {
                dependsIndent =
                    DEPENDS_ON_FIELD.test(line) && !DEPENDS_ON_FIELD.exec(line)?.[1]?.trim() ? indent : -1;
                depIndent = -1;
                dep = "";
                continue;
            }
            if (dependsIndent < 0 || indent <= dependsIndent)
                continue;
            if (depIndent === -1 || indent === depIndent) {
                depIndent = indent;
                const depKey = SERVICE_KEY.exec(line);
                dep = depKey ? (depKey[1] ?? depKey[2] ?? depKey[3] ?? "") : "";
                continue;
            }
            if (!dep)
                continue;
            const condMatch = CONDITION_FIELD.exec(line);
            if (!condMatch)
                continue;
            const condition = condMatch[1].trim().replace(/^["']|["']$/g, "");
            if (condition === "service_completed_successfully") {
                const label = `depends_on condition "${condition}" on ${dep} for ${service} is not carried over; ${service} waits only for ${dep} to start`;
                if (!seen.has(label)) {
                    seen.add(label);
                    findings.push({ label, anchor: "cov-depends-on-condition" });
                }
            }
        }
    }
    return findings;
}
const TOP_NAME_FIELD = /^name\s*:\s*(.+)$/;
const INCLUDE_KEY = /^include\s*:\s*(.*)$/;
const PROFILES_FIELD = /^\s*profiles\s*:\s*(.*)$/;
/** Extracts top-level `include:` file paths from a Compose file. */
export function composeIncludeTargets(composeText) {
    const targets = [];
    let inInclude = false;
    let itemIndent = -1;
    for (const rawLine of composeText.split("\n")) {
        const line = stripYamlComment(rawLine).trimEnd();
        if (!line.trim())
            continue;
        const indent = line.length - line.trimStart().length;
        if (indent === 0) {
            inInclude = INCLUDE_KEY.test(line);
            itemIndent = -1;
            const inline = INCLUDE_KEY.exec(line)?.[1]?.trim() ?? "";
            if (inline.startsWith("[")) {
                for (const item of inline.replace(/[[\]]/g, "").split(",")) {
                    const clean = item.trim().replace(/^["']|["']$/g, "");
                    if (clean)
                        targets.push(clean);
                }
            }
            continue;
        }
        if (!inInclude)
            continue;
        if (itemIndent === -1)
            itemIndent = indent;
        const itemMatch = /^\s*-\s*(.+)$/.exec(line);
        if (itemMatch) {
            const value = itemMatch[1].trim().replace(/^["']|["']$/g, "");
            if (value && !value.startsWith("path:"))
                targets.push(value);
            continue;
        }
        const pathMatch = /^\s*path\s*:\s*(.+)$/.exec(line);
        if (pathMatch) {
            const value = pathMatch[1].trim().replace(/^["']|["']$/g, "");
            if (value)
                targets.push(value);
        }
    }
    return targets;
}
/** Returns any `include:` targets in the root Compose file that do not exist on disk. */
export function missingComposeIncludeTargets(dir, exists = existsSync, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const candidates = ["compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml"];
    const missing = [];
    for (const file of candidates) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        for (const target of composeIncludeTargets(text)) {
            if (!exists(join(dir, target)) && !missing.includes(target))
                missing.push(target);
        }
        break;
    }
    return missing;
}
/** Reports dropped top-level `name`, `include`, and per-service `profiles` (#641). */
export function composeStructureFindings(dir, files, importerStdout, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const findings = [];
    const seen = new Set();
    const add = (label, anchor) => {
        if (seen.has(label))
            return;
        seen.add(label);
        findings.push({ label, anchor });
    };
    for (const file of files) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        let inServices = false;
        let serviceIndent = -1;
        let fieldIndent = -1;
        let service = "";
        for (const rawLine of text.split("\n")) {
            const line = stripYamlComment(rawLine).trimEnd();
            if (!line.trim())
                continue;
            const indent = line.length - line.trimStart().length;
            if (indent === 0) {
                const nameMatch = TOP_NAME_FIELD.exec(line);
                if (nameMatch) {
                    const name = nameMatch[1].trim().replace(/^["']|["']$/g, "");
                    if (name) {
                        add(`top-level name "${name}" is not carried over; Flisk names the project from its directory`, "cov-top-level-name");
                    }
                }
                inServices = SERVICES_KEY.test(line);
                serviceIndent = -1;
                fieldIndent = -1;
                service = "";
                continue;
            }
            if (!inServices)
                continue;
            if (serviceIndent === -1)
                serviceIndent = indent;
            if (indent === serviceIndent) {
                const key = SERVICE_KEY.exec(line);
                service = key ? (key[1] ?? key[2] ?? key[3] ?? "") : "";
                fieldIndent = -1;
                continue;
            }
            if (!service)
                continue;
            if (fieldIndent === -1)
                fieldIndent = indent;
            if (indent === fieldIndent && PROFILES_FIELD.test(line) && !/profiles/.test(importerStdout)) {
                add(`profiles for ${service} is not carried over; every imported service starts on flisk up`, "cov-profiles");
            }
        }
        const includes = composeIncludeTargets(text);
        if (includes.length > 0) {
            add(`include is not supported by flisk import (${includes.join(", ")})`, "cov-include");
        }
    }
    return findings;
}
const BUILD_KEY = /^\s*build\s*:\s*(.*)$/;
const TARGET_KEY = /^\s*target\s*:\s*(.*)$/;
const CONTEXT_KEY = /^\s*context\s*:\s*(.*)$/;
const DOCKERFILE_KEY = /^\s*dockerfile\s*:\s*(.*)$/;
const ARGS_KEY = /^\s*args\s*:\s*(.*)$/;
/** Extracts per-service `build.target` and `build.args` from a Compose file (#612). */
export function parseComposeBuildSpecs(composeText) {
    const specs = new Map();
    let inServices = false;
    let serviceIndent = -1;
    let fieldIndent = -1;
    let buildIndent = -1;
    let argsIndent = -1;
    let service = "";
    const ensure = (svc) => {
        let entry = specs.get(svc);
        if (!entry) {
            entry = { service: svc, context: ".", dockerfile: "Dockerfile", args: [] };
            specs.set(svc, entry);
        }
        return entry;
    };
    for (const rawLine of composeText.split("\n")) {
        const line = stripYamlComment(rawLine).trimEnd();
        if (!line.trim())
            continue;
        const indent = line.length - line.trimStart().length;
        if (indent === 0) {
            inServices = SERVICES_KEY.test(line);
            serviceIndent = -1;
            fieldIndent = -1;
            buildIndent = -1;
            argsIndent = -1;
            service = "";
            continue;
        }
        if (!inServices)
            continue;
        if (serviceIndent === -1)
            serviceIndent = indent;
        if (indent === serviceIndent) {
            const key = SERVICE_KEY.exec(line);
            service = key ? (key[1] ?? key[2] ?? key[3] ?? "") : "";
            fieldIndent = -1;
            buildIndent = -1;
            argsIndent = -1;
            continue;
        }
        if (!service)
            continue;
        if (fieldIndent === -1)
            fieldIndent = indent;
        if (indent === fieldIndent) {
            buildIndent = BUILD_KEY.test(line) && !BUILD_KEY.exec(line)?.[1]?.trim() ? indent : -1;
            argsIndent = -1;
            continue;
        }
        if (buildIndent < 0 || indent <= buildIndent)
            continue;
        if (argsIndent >= 0 && indent > argsIndent) {
            const argKey = SERVICE_KEY.exec(line);
            const argName = argKey?.[1] ?? argKey?.[2] ?? argKey?.[3];
            if (argName)
                ensure(service).args.push(argName);
            continue;
        }
        argsIndent = -1;
        const ctxMatch = CONTEXT_KEY.exec(line);
        if (ctxMatch)
            ensure(service).context = ctxMatch[1].trim().replace(/^["']|["']$/g, "");
        const dfMatch = DOCKERFILE_KEY.exec(line);
        if (dfMatch)
            ensure(service).dockerfile = dfMatch[1].trim().replace(/^["']|["']$/g, "");
        const targetMatch = TARGET_KEY.exec(line);
        if (targetMatch) {
            const target = targetMatch[1].trim().replace(/^["']|["']$/g, "");
            if (target)
                ensure(service).target = target;
        }
        if (ARGS_KEY.test(line) && !ARGS_KEY.exec(line)?.[1]?.trim()) {
            argsIndent = indent;
        }
    }
    return [...specs.values()];
}
/** Returns error messages for any `build.target` stage that does not exist in its Dockerfile. */
export function missingBuildTargetErrors(dir, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const candidates = ["compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml"];
    const errors = [];
    for (const file of candidates) {
        const compose = readFile(join(dir, file));
        if (!compose)
            continue;
        for (const spec of parseComposeBuildSpecs(compose)) {
            if (!spec.target)
                continue;
            const dfPath = join(dir, spec.context, spec.dockerfile);
            const dfText = readFile(dfPath);
            if (dfText === null)
                continue;
            const stagePattern = new RegExp(`^\\s*FROM\\s+[^\\n]+?\\s+AS\\s+${spec.target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "im");
            if (!stagePattern.test(dfText)) {
                errors.push(`service "${spec.service}" build.target "${spec.target}" not found in ${spec.dockerfile}`);
            }
        }
        break;
    }
    return errors;
}
/** Coverage findings for `build.target` (dropped) and `build.args` (translated) (#612). */
export function buildTargetAndArgsFindings(dir, files, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const dropped = [];
    const byDesign = [];
    const seen = new Set();
    for (const file of files) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        for (const spec of parseComposeBuildSpecs(text)) {
            if (spec.target) {
                const label = `build.target "${spec.target}" for ${spec.service} is not carried over; Flisk builds the default Dockerfile stage`;
                if (!seen.has(label)) {
                    seen.add(label);
                    dropped.push({ label, anchor: "cov-build-target" });
                }
            }
            if (spec.args.length > 0) {
                const label = `build.args for ${spec.service} (${spec.args.join(", ")}) are written to service.json buildArgs`;
                if (!seen.has(label)) {
                    seen.add(label);
                    byDesign.push({ label, anchor: "cov-build-args" });
                }
            }
        }
    }
    return { dropped, byDesign };
}
const ENVIRONMENT_FIELD = /^\s*environment\s*:\s*(.*)$/;
const ENV_DEFAULT_VAR = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-|-|:\?|\?)[^}]*\}/g;
const BARE_ENV_VAR = /(^|[^$])\$([A-Za-z_][A-Za-z0-9_]*)/g;
/**
 * Finds `${VAR:-default}` fallbacks (whose default is dropped) and bare `$VAR` references
 * (which the importer's `.env` note omits) inside Compose `environment:` blocks (#640).
 */
export function envInterpolationFindings(dir, files, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const dropped = [];
    const approximated = [];
    const seen = new Set();
    const add = (bucket, label) => {
        if (seen.has(label))
            return;
        seen.add(label);
        bucket.push({ label, anchor: "cov-env-interpolation" });
    };
    for (const file of files) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        let inServices = false;
        let serviceIndent = -1;
        let fieldIndent = -1;
        let envIndent = -1;
        let service = "";
        for (const rawLine of text.split("\n")) {
            const line = stripYamlComment(rawLine).trimEnd();
            if (!line.trim())
                continue;
            const indent = line.length - line.trimStart().length;
            if (indent === 0) {
                inServices = SERVICES_KEY.test(line);
                serviceIndent = -1;
                fieldIndent = -1;
                envIndent = -1;
                service = "";
                continue;
            }
            if (!inServices)
                continue;
            if (serviceIndent === -1)
                serviceIndent = indent;
            if (indent === serviceIndent) {
                const key = SERVICE_KEY.exec(line);
                service = key ? (key[1] ?? key[2] ?? key[3] ?? "") : "";
                fieldIndent = -1;
                envIndent = -1;
                continue;
            }
            if (!service)
                continue;
            if (fieldIndent === -1)
                fieldIndent = indent;
            if (indent === fieldIndent) {
                envIndent =
                    ENVIRONMENT_FIELD.test(line) && !ENVIRONMENT_FIELD.exec(line)?.[1]?.trim() ? indent : -1;
                continue;
            }
            if (envIndent < 0 || indent <= envIndent)
                continue;
            for (const match of line.matchAll(ENV_DEFAULT_VAR)) {
                add(dropped, `env interpolation default for ${match[1]} in ${service} is not carried over; ${match[1]} reads from .env without a fallback (optional/with-default)`);
            }
            for (const match of line.matchAll(BARE_ENV_VAR)) {
                add(approximated, `env in ${service} reads bare $${match[2]} from the project .env; add ${match[2]} there`);
            }
        }
    }
    return { dropped, approximated };
}
const CACHE_FROM_FIELD = /^\s*cache_from\s*:\s*(.*)$/;
/** Services in a Compose file that declare `build.cache_from`, which the importer drops. */
export function composeBuildCacheFromServices(composeText) {
    const services = [];
    let inServices = false;
    let serviceIndent = -1;
    let fieldIndent = -1;
    let buildIndent = -1;
    let service = "";
    for (const rawLine of composeText.split("\n")) {
        const line = stripYamlComment(rawLine).trimEnd();
        if (!line.trim())
            continue;
        const indent = line.length - line.trimStart().length;
        if (indent === 0) {
            inServices = SERVICES_KEY.test(line);
            serviceIndent = -1;
            fieldIndent = -1;
            buildIndent = -1;
            service = "";
            continue;
        }
        if (!inServices)
            continue;
        if (serviceIndent === -1)
            serviceIndent = indent;
        if (indent === serviceIndent) {
            const key = SERVICE_KEY.exec(line);
            service = key ? (key[1] ?? key[2] ?? key[3] ?? "") : "";
            fieldIndent = -1;
            buildIndent = -1;
            continue;
        }
        if (!service)
            continue;
        if (fieldIndent === -1)
            fieldIndent = indent;
        if (indent === fieldIndent) {
            buildIndent = BUILD_KEY.test(line) && !BUILD_KEY.exec(line)?.[1]?.trim() ? indent : -1;
            continue;
        }
        if (buildIndent >= 0 && indent > buildIndent && CACHE_FROM_FIELD.test(line)) {
            if (!services.includes(service))
                services.push(service);
        }
    }
    return services;
}
/** Dropped findings for `build.cache_from` keys that `flisk-import` omits without a note. */
export function buildCacheFromFindings(dir, files, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const findings = [];
    const seen = new Set();
    for (const file of files) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        for (const service of composeBuildCacheFromServices(text)) {
            const label = `build.cache_from for ${service} is not carried over; the imported build will not use those cache sources`;
            if (seen.has(label))
                continue;
            seen.add(label);
            findings.push({ label, anchor: "cov-build-cache-from" });
        }
    }
    return findings;
}
const ENV_FILE_FIELD = /^\s*env_file\s*:\s*(.*)$/;
const ENV_LIST_ENTRY = /^\s*-\s+(.*)$/;
const ENV_PATH_FIELD = /^path\s*:\s*(.*)$/;
const ENV_REQUIRED_FIELD = /^required\s*:\s*(.*)$/;
function unquoteYamlValue(value) {
    const quoted = /^(["'])(.*)\1$/.exec(value);
    return quoted?.[2] ?? value;
}
/**
 * The `env_file` entries a Compose text declares, per service: a scalar, a block list of scalars
 * or `{path, required}` maps, or a flow list. `required` is false only where Compose says so.
 */
export function composeEnvFiles(composeText) {
    const entries = [];
    let inServices = false;
    let serviceIndent = -1;
    let fieldIndent = -1;
    let service = "";
    let envListIndent = -1;
    let inEnvList = false;
    let current;
    const add = (raw) => {
        const path = unquoteYamlValue(raw.trim());
        if (path)
            entries.push({ service, path, required: true });
    };
    for (const rawLine of composeText.split("\n")) {
        const line = stripYamlComment(rawLine).trimEnd();
        if (!line.trim())
            continue;
        const indent = line.length - line.trimStart().length;
        if (indent === 0) {
            inServices = SERVICES_KEY.test(line);
            serviceIndent = -1;
            fieldIndent = -1;
            service = "";
            envListIndent = -1;
            inEnvList = false;
            current = undefined;
            continue;
        }
        if (!inServices)
            continue;
        if (serviceIndent === -1)
            serviceIndent = indent;
        if (indent === serviceIndent) {
            const key = SERVICE_KEY.exec(line);
            service = key ? (key[1] ?? key[2] ?? key[3] ?? "") : "";
            fieldIndent = -1;
            envListIndent = -1;
            inEnvList = false;
            current = undefined;
            continue;
        }
        if (!service)
            continue;
        if (fieldIndent === -1)
            fieldIndent = indent;
        if (indent === fieldIndent) {
            envListIndent = -1;
            inEnvList = false;
            current = undefined;
            const field = ENV_FILE_FIELD.exec(line);
            if (!field?.[1] && field)
                inEnvList = true;
            else if (field?.[1]) {
                const raw = field[1].trim();
                if (raw.startsWith("[")) {
                    for (const part of raw.slice(1, raw.lastIndexOf("]")).split(","))
                        add(part);
                }
                else
                    add(raw);
            }
            continue;
        }
        if (!inEnvList)
            continue;
        if (envListIndent === -1)
            envListIndent = indent;
        if (indent === envListIndent) {
            current = undefined;
            const item = ENV_LIST_ENTRY.exec(line);
            const value = item?.[1]?.trim();
            if (!value)
                continue;
            const pathField = ENV_PATH_FIELD.exec(value);
            if (pathField?.[1]) {
                current = { service, path: unquoteYamlValue(pathField[1].trim()), required: true };
            }
            else if (!value.startsWith("{")) {
                current = { service, path: unquoteYamlValue(value), required: true };
            }
            if (current?.path)
                entries.push(current);
            continue;
        }
        if (indent > envListIndent && current) {
            const required = ENV_REQUIRED_FIELD.exec(line.trimStart());
            if (required?.[1])
                current.required = !/^false$/i.test(required[1].trim());
        }
    }
    return entries;
}
/**
 * The required `env_file` references a Compose file declares that do not exist (#593): the
 * importer carries the paths into `envFile` without checking them, so a missing file (which
 * Compose would reject) would otherwise import silently. Read from the Compose file like the
 * port-range finding, because the plan never mentions `env_file`.
 */
export function envFileFindings(dir, files, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const findings = [];
    const seen = new Set();
    for (const file of files) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        for (const entry of composeEnvFiles(text)) {
            if (!entry.required || entry.path.includes("$") || isAbsolute(entry.path))
                continue;
            if (readFile(join(dir, entry.path)) !== null)
                continue;
            const label = `${entry.service}: env_file "${entry.path}" does not exist in the Compose project; ` +
                "the imported envFile reference points at a missing file (Compose would reject it)";
            if (seen.has(label))
                continue;
            seen.add(label);
            findings.push({ label, anchor: TABLE_ANCHOR });
        }
    }
    return findings;
}
const FIELD_LINE = /^\s*([A-Za-z_]+)\s*:\s*(.*)/;
const LIST_ITEM = /^\s*-\s*(?:source\s*:\s*)?["']?([^"'\s#:]+)["']?$/;
/**
 * The entries a service's `secrets:` or `configs:` list references, per service, read from the
 * Compose file. Handles `- name`, `- source: name` and the inline `[a, b]` form; the top-level
 * `secrets:` and `configs:` declarations are not service references and are left out.
 */
export function composeServiceReferences(composeText, field) {
    const references = [];
    let inServices = false;
    let serviceIndent = -1;
    let fieldIndent = -1;
    let service = "";
    let current = null;
    for (const rawLine of composeText.split("\n")) {
        const line = stripYamlComment(rawLine).trimEnd();
        if (!line.trim())
            continue;
        const indent = line.length - line.trimStart().length;
        if (indent === 0) {
            inServices = SERVICES_KEY.test(line);
            serviceIndent = -1;
            fieldIndent = -1;
            service = "";
            current = null;
            continue;
        }
        if (!inServices)
            continue;
        if (serviceIndent === -1)
            serviceIndent = indent;
        if (indent === serviceIndent) {
            const key = SERVICE_KEY.exec(line);
            service = key ? (key[1] ?? key[2] ?? key[3] ?? "") : "";
            fieldIndent = -1;
            current = null;
            continue;
        }
        if (!service)
            continue;
        if (fieldIndent === -1)
            fieldIndent = indent;
        if (indent === fieldIndent && !line.trimStart().startsWith("-")) {
            current = null;
            const keyMatch = FIELD_LINE.exec(line);
            if (!keyMatch || keyMatch[1] !== field)
                continue;
            const entry = { service, names: [] };
            const inline = keyMatch[2].trim();
            if (inline.startsWith("[")) {
                for (const name of inline.replace(/[[\]]/g, "").split(",")) {
                    if (name.trim())
                        entry.names.push(name.trim());
                }
            }
            else {
                current = entry;
            }
            references.push(entry);
            continue;
        }
        if (!current)
            continue;
        const item = LIST_ITEM.exec(line);
        if (item)
            current.names.push(item[1]);
    }
    return references.filter((reference) => reference.names.length > 0);
}
/**
 * The service-level `secrets:` and `configs:` a Compose file references (#590). The importer does
 * not translate them, so each is a dropped finding naming the service and entries, with the Flisk
 * mechanism to use instead.
 */
export function serviceSecretsConfigsFindings(dir, files, readFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null) {
    const findings = [];
    const seen = new Set();
    const add = (label) => {
        if (seen.has(label))
            return;
        seen.add(label);
        findings.push({ label, anchor: "cov-service-secrets-configs" });
    };
    for (const file of files) {
        const text = readFile(join(dir, file));
        if (!text)
            continue;
        for (const { service, names } of composeServiceReferences(text, "secrets")) {
            const list = names.map((name) => `"${name}"`).join(", ");
            const noun = names.length === 1 ? "secret" : "secrets";
            const verb = names.length === 1 ? "is" : "are";
            add(`${service}: ${noun} ${list} ${verb} not translated; ` +
                "use secrets.required in service.json and the project .env instead");
        }
        for (const { service, names } of composeServiceReferences(text, "configs")) {
            const list = names.map((name) => `"${name}"`).join(", ");
            const noun = names.length === 1 ? "config" : "configs";
            const verb = names.length === 1 ? "is" : "are";
            add(`${service}: ${noun} ${list} ${verb} not translated; ` +
                "Flisk does not mount Compose configs, so pass their values as env in service.json");
        }
    }
    return findings;
}
/**
 * The one block `flisk import` prints after the plan (#3108): each finding with the anchor of
 * its row in docs/project/ADOPTER-COVERAGE.md. Empty when nothing was dropped, approximated or
 * skipped by design.
 */
export function formatCoverageBlock(coverage) {
    const groups = [
        ["dropped", "dropped"],
        ["approximated", "approximated"],
        ["byDesign", "by design"],
    ];
    const lines = [];
    for (const [category, title] of groups) {
        const findings = coverage[category];
        if (findings.length === 0)
            continue;
        lines.push(`  ${title}:`);
        for (const finding of findings) {
            lines.push(`    - ${finding.label} (${COVERAGE_DOC}#${finding.anchor})`);
        }
    }
    if (lines.length === 0)
        return "";
    return [
        "Some Compose features did not translate exactly:",
        ...lines,
        `  coverage: ${COVERAGE_DOC_URL}#${TABLE_ANCHOR}`,
    ].join("\n");
}
