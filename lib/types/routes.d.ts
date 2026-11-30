import { type WorkbenchExample } from './protocol.ts';
/** Resource limits for individual requests and video results. */
export interface Limits {
    readonly requestTimeoutMs: number;
    readonly maxUploadBytes: number;
    /** Total deadline for a Fish Audio preview, which may make several cloud requests. */
    readonly fishPreviewTimeoutMs?: number;
}
/**
 * Create bounded workbench routes for a single loopback renderer.
 * @param endpoint - validated origin of the existing LTX service.
 * @param voiceEndpoint - authenticated private base URL of the Qwen voice store.
 * @param limits - request deadline and byte limits.
 * @param lifetime - aborts outstanding HTTP work when this activation unloads.
 * @param token - private renderer credential.
 * @param transport - HTTP transport for the renderer.
 * @param resolveFishKey - reads the effective Fish Audio credential for the current operation.
 * @param example - optional starter inputs and their validated reference image.
 * @returns Readiness, voice library, submission, status and streaming handlers.
 */
export declare function createRoutes(endpoint: URL, voiceEndpoint: URL, limits: Limits, lifetime: AbortSignal, token: string, transport: typeof fetch, resolveFishKey: () => Promise<string | undefined>, example?: {
    readonly details: WorkbenchExample;
    readonly reference: Blob;
}): {
    setup: (request: Request) => Promise<Response>;
    exampleReference: (request: Request) => Promise<Response>;
    listClones: (request: Request) => Promise<Response>;
    editVoice: (request: Request) => Promise<Response>;
    createVoice: (request: Request) => Promise<Response>;
    previewFish: (request: Request) => Promise<Response>;
    fishAudio: (request: Request) => Promise<Response>;
    fishPresets: (request: Request) => Promise<Response>;
    submit: (request: Request) => Promise<Response>;
    status: (request: Request) => Promise<Response>;
    video: (request: Request) => Promise<Response>;
};
