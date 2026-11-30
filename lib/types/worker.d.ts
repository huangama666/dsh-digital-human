/** Read one bounded listener address from a managed Python process. */
import type { SubprocessHandle } from '@deepseek-ai/dsh-subprocess';
/**
 * Wait for the worker's loopback listener or its startup failure.
 * @param worker - process with a piped readiness frame.
 * @param signal - activation cancellation and startup deadline.
 * @returns The assigned port.
 */
export declare function readPort(worker: SubprocessHandle, signal: AbortSignal): Promise<number>;
