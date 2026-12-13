// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import {
  isResourceCreateType,
  RESOURCE_CREATE_TYPE_VALUES,
  RESOURCE_FILTER_TYPE_VALUES,
} from "../types/index.js";

/** `sdk` registers a package that already has a service.json instead of scaffolding code. */
export const RESOURCE_REGISTER_TYPE = "sdk";

/** The short spelling of `bring-your-own`; both `--type` commands accept it. */
export const RESOURCE_BYO_ALIAS = "byo";
export const RESOURCE_BYO_TYPE = "bring-your-own";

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
export const FILTER_ONLY_RESOURCE_TYPES: readonly string[] = RESOURCE_FILTER_TYPE_VALUES.filter(
  (type) => !isResourceCreateType(type),
);

export const RESOURCE_TYPE_VOCABULARY: readonly ResourceTypeVocabularyEntry[] = [
  ...RESOURCE_CREATE_TYPE_VALUES.map((value) => ({
    value,
    creatable: true,
    filterable: (RESOURCE_FILTER_TYPE_VALUES as readonly string[]).includes(value),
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

export type ResourceTypeScope = "create" | "filter";

function entriesFor(scope: ResourceTypeScope): ResourceTypeVocabularyEntry[] {
  return RESOURCE_TYPE_VOCABULARY.filter((entry) =>
    scope === "create" ? entry.creatable : entry.filterable,
  );
}

/** The raw spellings one scope accepts, aliases included. */
export function resourceTypeValues(scope: ResourceTypeScope): string[] {
  return entriesFor(scope).map((entry) => entry.value);
}

function labelFor(entry: ResourceTypeVocabularyEntry, scope: ResourceTypeScope): string {
  if (scope === "create" && entry.value === RESOURCE_REGISTER_TYPE) {
    return `${entry.value} (register an existing package with a service.json)`;
  }
  if (!entry.creatable) return `${entry.value} (filter only)`;
  return entry.value;
}

/**
 * One line listing the spellings of a scope, with filter-only types labelled. Aliases are left
 * out because they are not separate types; `formatResourceTypeAliases` documents them next to it.
 */
export function formatResourceTypeValues(scope: ResourceTypeScope): string {
  return entriesFor(scope)
    .filter((entry) => entry.aliasOf === undefined)
    .map((entry) => labelFor(entry, scope))
    .join(", ");
}

/** The list `flisk resource --type` advertises. */
export function formatCreatableResourceTypes(): string {
  return formatResourceTypeValues("create");
}

/** The list `flisk resources --type` advertises. */
export function formatFilterableResourceTypes(): string {
  return formatResourceTypeValues("filter");
}

/** `library, migrator`: types that exist in a manifest but cannot be created by `flisk resource`. */
export function formatFilterOnlyResourceTypes(): string {
  return FILTER_ONLY_RESOURCE_TYPES.join(", ");
}

/** `byo (alias for bring-your-own)`: the spellings both commands accept without advertising them as types. */
export function formatResourceTypeAliases(): string {
  return RESOURCE_TYPE_VOCABULARY.filter((entry) => entry.aliasOf !== undefined)
    .map((entry) => `${entry.value} (alias for ${entry.aliasOf})`)
    .join(", ");
}
