import { Command, Option } from "commander";
export interface ListResourcesOptions {
    verbose?: boolean;
    stack?: string | boolean;
    type?: string;
    noStack?: boolean;
    ports?: boolean;
    json?: boolean;
    /** Set by `flisk agent list`: agent wording in the text view. The JSON envelope is unchanged. */
    agentList?: boolean;
}
export declare function runResourcesList(options: ListResourcesOptions): Promise<void>;
export declare function createNoStackOption(description: string): Option;
export declare const resourcesCommand: Command;
