/** `sdk` registers a package that already has a service.json instead of scaffolding code. */
export declare const RESOURCE_REGISTER_TYPE = "sdk";
/** The short spelling of `bring-your-own`; both `--type` commands accept it. */
export declare const RESOURCE_BYO_ALIAS = "byo";
export declare const RESOURCE_BYO_TYPE = "bring-your-own";
/**
 * The resource-type vocabulary of the CLI (#581). `flisk resource --type` (creation) and
 * `flisk resources --type` (filtering) both render their help and errors from this table, so the
 * two commands cannot disagree about a name, an alias or which types are filter-only.
 */
export interface ResourceTypeVocabularyEntry {
    /** The spelling a user types. */
    readonly value: string;
    /** `flisk resource --type` accepts the spelling (scaffold or register). */
    readonly creatable: boolean;
    /** `flisk resources --type` accepts the spelling (select stored resources). */
    readonly filterable: boolean;
    /** The stored type this spelling stands for, when it is an alias. */
    readonly aliasOf?: string;
}
/** Types a stored service.json can have, but `flisk resource` cannot create. */
export declare const FILTER_ONLY_RESOURCE_TYPES: readonly string[];
export declare const RESOURCE_TYPE_VOCABULARY: readonly ResourceTypeVocabularyEntry[];
export type ResourceTypeScope = "create" | "filter";
/** The raw spellings one scope accepts, aliases included. */
export declare function resourceTypeValues(scope: ResourceTypeScope): string[];
/**
 * One line listing the spellings of a scope, with filter-only types labelled. Aliases are left
 * out because they are not separate types; `formatResourceTypeAliases` documents them next to it.
 */
export declare function formatResourceTypeValues(scope: ResourceTypeScope): string;
/** The list `flisk resource --type` advertises. */
export declare function formatCreatableResourceTypes(): string;
/** The list `flisk resources --type` advertises. */
export declare function formatFilterableResourceTypes(): string;
/** `library, migrator`: types that exist in a manifest but cannot be created by `flisk resource`. */
export declare function formatFilterOnlyResourceTypes(): string;
/** `byo (alias for bring-your-own)`: the spellings both commands accept without advertising them as types. */
export declare function formatResourceTypeAliases(): string;
