/** The Compose file from issue #184: a missing build context, a present one without a Dockerfile, and a good one. */
export declare const BUILD_CONTEXT_COMPOSE: string;
/** The service.json files the pinned importer writes for BUILD_CONTEXT_COMPOSE. */
export declare const BUILD_CONTEXT_SERVICE_MANIFESTS: Record<string, Record<string, unknown>>;
/** Writes BUILD_CONTEXT_SERVICE_MANIFESTS under `dir/services/g-svc/<service>/service.json`. */
export declare function writeBuildContextServiceManifests(dir: string): Record<string, string>;
/** The three services of BUILD_CONTEXT_COMPOSE, in the order the importer prints them. */
export declare const BUILD_CONTEXT_PLAN_SERVICES: ReadonlyArray<{
    name: string;
    dir: string;
    port: number;
}>;
/**
 * What the pinned importer prints for BUILD_CONTEXT_COMPOSE, built from the service table so
 * the three near-identical service blocks are spelled out once.
 */
export declare function buildContextPlan(): string;
