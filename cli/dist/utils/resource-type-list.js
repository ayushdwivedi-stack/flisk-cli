// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { isResourceCreateType, RESOURCE_CREATE_TYPE_VALUES, RESOURCE_FILTER_TYPE_VALUES, } from "../types/index.js";
/** `sdk` registers a package that already has a service.json instead of scaffolding code. */
export const RESOURCE_REGISTER_TYPE = "sdk";
/** The short spelling of `bring-your-own`; both `--type` commands accept it. */
export const RESOURCE_BYO_ALIAS = "byo";
export const RESOURCE_BYO_TYPE = "bring-your-own";
/** Types a stored service.json can have, but `flisk resource` cannot create. */
export const FILTER_ONLY_RESOURCE_TYPES = RESOURCE_FILTER_TYPE_VALUES.filter((type) => !isResourceCreateType(type));
export const RESOURCE_TYPE_VOCABULARY = [
    ...RESOURCE_CREATE_TYPE_VALUES.map((value) => ({
        value,
        creatable: true,
        filterable: RESOURCE_FILTER_TYPE_VALUES.includes(value),
    })),
    {
        value: RESOURCE_REGISTER_TYPE,
        creatable: true,
        filterable: true,
    },
    ...FILTER_ONLY_RESOURCE_TYPES.map((value) => ({
        value,
        creatable: false,
        filterable: true,
    })),
    {
        value: RESOURCE_BYO_ALIAS,
        creatable: true,
        filterable: true,
        aliasOf: RESOURCE_BYO_TYPE,
    },
];
function entriesFor(scope) {
    return RESOURCE_TYPE_VOCABULARY.filter((entry) => scope === "create" ? entry.creatable : entry.filterable);
}
/** The raw spellings one scope accepts, aliases included. */
export function resourceTypeValues(scope) {
    return entriesFor(scope).map((entry) => entry.value);
}
function labelFor(entry, scope) {
    if (scope === "create" && entry.value === RESOURCE_REGISTER_TYPE) {
        return `${entry.value} (register an existing package with a service.json)`;
    }
    if (!entry.creatable)
        return `${entry.value} (filter only)`;
    return entry.value;
}
/**
 * One line listing the spellings of a scope, with filter-only types labelled. Aliases are left
 * out because they are not separate types; `formatResourceTypeAliases` documents them next to it.
 */
export function formatResourceTypeValues(scope) {
    return entriesFor(scope)
        .filter((entry) => entry.aliasOf === undefined)
        .map((entry) => labelFor(entry, scope))
        .join(", ");
}
/** The list `flisk resource --type` advertises. */
export function formatCreatableResourceTypes() {
    return formatResourceTypeValues("create");
}
/** The list `flisk resources --type` advertises. */
export function formatFilterableResourceTypes() {
    return formatResourceTypeValues("filter");
}
/** `library, migrator`: types that exist in a manifest but cannot be created by `flisk resource`. */
export function formatFilterOnlyResourceTypes() {
    return FILTER_ONLY_RESOURCE_TYPES.join(", ");
}
/** `byo (alias for bring-your-own)`: the spellings both commands accept without advertising them as types. */
export function formatResourceTypeAliases() {
    return RESOURCE_TYPE_VOCABULARY.filter((entry) => entry.aliasOf !== undefined)
        .map((entry) => `${entry.value} (alias for ${entry.aliasOf})`)
        .join(", ");
}
