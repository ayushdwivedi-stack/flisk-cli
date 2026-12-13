import { Command } from "commander";
import type { DiscoveredResource } from "../types/index.js";
export interface FrontendTarget {
    name: string;
    url: string;
}
export type FrontendRunStatus = "running" | "not-running" | "not-in-run";
export interface FrontendRunInspection {
    status: FrontendRunStatus;
    /** Targets that are part of the running stack, or all targets when no stack is running yet. */
    activeTargets: FrontendTarget[];
}
/**
 * Inspects whether the running stack includes any of `targets`.
 *
 * - `"running"`: a stack is running (or starting up) and at least one target is part of it.
 * - `"not-in-run"`: a stack is running, but none of `targets` is included (for example after `flisk up --only <other>`).
 * - `"not-running"`: no stack is running for this project.
 */
export declare function inspectFrontendRun(projectRoot: string, targets: readonly FrontendTarget[]): Promise<FrontendRunInspection>;
/**
 * Container projects wait out the startup grace period once `flisk up` has started Tilt, which it
 * records in the saved host-port plan, or while a Tilt answers with at least one target enabled.
 * Native projects wait only while their supervisor is alive and at least one target is in the run.
 * Without either, nothing is coming up to wait for.
 */
export declare function shouldWaitForFrontend(projectRoot: string, targets?: readonly FrontendTarget[]): Promise<boolean>;
/** The frontends of the current project, with the URL each one is published under. */
export declare function listFrontendTargets(projectRoot: string): Promise<FrontendTarget[]>;
/** The frontends to act on: the named one, or every frontend when no name is given. */
export declare function selectFrontends(targets: FrontendTarget[], name?: string): FrontendTarget[];
/** Says which frontends exist, the way `resource not found` names the project's resources. */
export declare function unknownFrontendSuggestions(name: string, targets: FrontendTarget[]): string[];
export interface NamedResourceProblem {
    message: string;
    suggestions: string[];
}
/**
 * Why a named resource cannot be opened, or undefined when it is one of the frontends. The name is
 * checked before the "project has no frontend" case, so a typo or a backend name is never answered
 * as if no name had been given.
 */
export declare function explainUnopenableName(name: string, { targets, resources }: {
    targets: FrontendTarget[];
    resources: DiscoveredResource[];
}): NamedResourceProblem | undefined;
/**
 * In a native run, a named frontend whose recorded process has exited is stopped, even though the run
 * still lists it. Waiting for it would only end in "No frontend answered yet", which blames the wrong thing.
 */
export declare function explainFrontendStopped(projectRoot: string, selected: readonly FrontendTarget[]): NamedResourceProblem | null;
/** Explains why `flisk open` is failing immediately when the target frontend is excluded from the active run. */
export declare function explainFrontendNotInRun(selected: readonly FrontendTarget[]): NamedResourceProblem;
/** True when the URL answers. A booting frontend needs a moment, so this is asked more than once. */
export declare function isFrontendReady(url: string, timeoutMs?: number): Promise<boolean>;
/**
 * The first frontend that answers. Returns undefined when none answers within the wait, so the
 * caller can say so instead of opening a URL that refuses the connection.
 */
export declare function pickReadyFrontend(targets: FrontendTarget[], waitMs?: number, onWait?: (elapsedMs: number) => void): Promise<FrontendTarget | undefined>;
/**
 * The first frontend of the project that answers, or undefined when none does. With a wait of
 * zero this is a cheap "is a stack for this project already running?" check.
 */
export declare function findReadyFrontend(projectRoot: string, waitMs?: number, onWait?: (elapsedMs: number) => void): Promise<FrontendTarget | undefined>;
/**
 * Opens the first ready frontend, or prints its URL when isPrintOnly is set. Returns the URL,
 * or null when there is no ready frontend.
 */
export declare function openFirstFrontend(projectRootOverride?: string, options?: {
    isPrintOnly?: boolean;
    resource?: string;
}): Promise<string | null>;
export declare const openCommand: Command;
