import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { type Limits } from './routes.ts';
/** Loader entry and plugin inventory identity. */
export declare const name = "digital-human";
/** Host services that own credentials, authenticated routing and child process ranges. */
export declare const inject: string[];
/** Deployment configuration for the migrated LTX-2.5 and Qwen runtimes. */
export interface Config extends Limits {
    /** Absolute runtime and data directory. Defaults to digital-human in the current Harness home. */
    readonly runtimeDirectory?: string;
    /** Executable search path for FFmpeg and Python child utilities. */
    readonly runtimePath: string;
    /** Deadline for both private listeners to start. */
    readonly startupTimeoutMs: number;
    /** Time to exit before the subprocess provider escalates termination. */
    readonly graceMs: number;
    /** Deadline for preparing one Fish Audio preview, including segmentation. */
    readonly fishPreviewTimeoutMs: number;
    /** Maximum native video edge, rounded down to LTX's 64-pixel grid. */
    readonly renderMaxEdge: number;
    /** Native video pixel budget; larger canvases use more GPU memory and time. */
    readonly renderMaxPixels: number;
    /** Optional local reference and completed render used when opening an empty workbench. */
    readonly defaultExample?: {
        readonly referenceFile: string;
        readonly script: string;
        readonly voiceId: string;
        readonly jobId: string;
    } | null;
}
/** Validate the optional runtime location and resource limits. */
export declare const Config: z<Config>;
/**
 * Start the migrated voice and render workers and expose owner-only routes.
 * Unload cancels unfinished generation, waits for both process ranges and
 * keeps finished MP4 files in the project output directory.
 * @param ctx - Host context owning the routes and process lifetime.
 * @param config - validated deployment paths and resource limits.
 */
export declare function apply(ctx: Context, config: Config): Promise<void>;
