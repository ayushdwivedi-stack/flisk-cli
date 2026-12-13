import type { ImportPlannedService, ImportPlannedWrite } from "./plan.js";
import type { CoverageFinding } from "./summary.js";
/**
 * A planned build whose context directory or Dockerfile is not on disk (#184): the importer
 * claims `dir/ with Dockerfile` for a build context it never checked, and writes a
 * service.json whose `buildContext` points nowhere. The importer lives in its own repo
 * (flisk-import), so this module checks the claim against the filesystem itself and lets
 * `flisk import` name it (summary.ts) and strip the dangling fields (run.ts).
 */
/** A planned build whose context directory or Dockerfile is not on disk. */
export interface MissingBuildContext {
    service: string;
    context: string;
    dockerfile: string;
    /** "context" when the directory itself is missing, "dockerfile" when only the file is. */
    missing: "context" | "dockerfile";
}
export type BuildContextStat = (path: string) => {
    isDirectory(): boolean;
    isFile(): boolean;
} | null | undefined;
/**
 * The planned services whose build claim is false: the context directory is missing, or the
 * directory is there but the Dockerfile is not. A context of "." is the import directory
 * itself, so it always exists; the Dockerfile inside it is still checked.
 */
export declare function findMissingBuildContexts(services: ImportPlannedService[], dir: string, statFn?: BuildContextStat): MissingBuildContext[];
/** Services in `dir`'s Compose file whose `build:` block uses `dockerfile_inline`. */
export declare function findInlineDockerfileServices(dir: string): Set<string>;
/**
 * The missing builds as dropped coverage findings, each naming the path that is not there, so
 * the summary prints them after the plan instead of letting the importer's `with Dockerfile`
 * stand unchallenged.
 */
export declare function missingBuildContextFindings(services: ImportPlannedService[], dir: string, statFn?: BuildContextStat): CoverageFinding[];
export type ReadManifestFile = (path: string) => string | null;
/** One service the importer planned, with the service.json it wrote or keeps. */
export interface PlannedServiceBuildWrite {
    name: string;
    build?: {
        context: string;
        dockerfile?: string;
    };
    /** The write path, plus the plan's action when known (`exists-kept` is never repaired). */
    write?: {
        path: string;
        action?: ImportPlannedWrite["action"];
    };
}
/**
 * Removes the dangling build fields the importer wrote for a missing build: a missing context
 * loses `buildContext` and `dockerfile` both, a present context with no Dockerfile loses only
 * `dockerfile`, so `flisk export compose` does not emit a `context:` that points at a missing
 * directory. A service the plan renamed is matched by its planned name; one that cannot be
 * matched, whose file the importer kept (`exists-kept`), or whose manifest cannot be read, is
 * left alone. Best effort throughout: a failure leaves the file as the importer wrote it.
 * Returns the paths that changed.
 */
export declare function syncImportedBuildContexts(services: PlannedServiceBuildWrite[], dir: string, options?: {
    readFile?: ReadManifestFile;
    writeFile?: (path: string, content: string) => void;
    stat?: BuildContextStat;
}): string[];
