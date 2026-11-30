/** Same-origin browser calls to the workbench's authenticated Host routes. */
import { type CloneVoice, type Expression, type FailureCode, type FishPreset, type FishPreviewId, type FishSettings, type FishVoice, type Job, type JobId, type Setup, type SpeechProvider, type Voice, type VoiceEdit } from '../protocol.ts';
/** A localized request failure. */
export declare class WorkbenchError extends Error {
    readonly code: FailureCode | 'sessionExpired' | 'submitUnknown';
    /** @param code - Copy key corresponding to the failure. */
    constructor(code: FailureCode | 'sessionExpired' | 'submitUnknown');
}
/**
 * Check renderer readiness and load its voice list.
 * @param signal - cancels the request when the workbench closes.
 * @returns Current readiness and configuration.
 */
export declare function loadSetup(signal: AbortSignal): Promise<Setup>;
/**
 * Load the configured example's reference so that it can be reused for generation.
 * @param name - Filename supplied by the workbench setup response.
 * @param signal - Cancels the download when the reference changes or the workbench closes.
 * @returns The image as a selectable reference file.
 */
export declare function loadExampleReference(name: string, signal: AbortSignal): Promise<File>;
/**
 * Submit one local render.
 * @param text - script read by the selected voice.
 * @param voice - Qwen voice selection or a completed Fish Audio preview ID.
 * @param expression - requested expression preset.
 * @param file - reference image or first-frame video.
 * @param signal - cancels submission before acknowledgement.
 * @returns The job identifier acknowledged by the renderer.
 */
export declare function submitJob(text: string, voice: Voice | FishPreviewId, expression: Expression, file: File, signal: AbortSignal): Promise<JobId>;
/**
 * Generate a complete Fish Audio preview for the given script and settings.
 * @param text - Script read aloud.
 * @param settings - Fish Audio model, voice and delivery settings.
 * @param signal - Cancels the browser's wait for the preview.
 * @returns The ID used by the audio player, preset save and render request.
 */
export declare function previewFish(text: string, settings: FishSettings, signal: AbortSignal): Promise<FishPreviewId>;
/**
 * Read the saved Fish Audio settings.
 * @param signal - Cancels the list request.
 * @returns Named presets in display order.
 */
export declare function listFishPresets(signal: AbortSignal): Promise<readonly FishPreset[]>;
/**
 * Save the settings attached to a completed preview.
 * @param name - Display name, also used to update an existing preset.
 * @param previewId - ID of the preview used to evaluate these settings.
 * @param signal - Cancels the wait for acknowledgement.
 * @returns The updated preset list.
 */
export declare function saveFishPreset(name: string, previewId: FishPreviewId, signal: AbortSignal): Promise<readonly FishPreset[]>;
/**
 * Save a reference recording and transcript with the selected speech provider.
 * @param form - Voice display name, verbatim transcript and audio file.
 * @param provider - Store the clone with Qwen or Fish Audio.
 * @param signal - Cancels the request when the workbench closes.
 * @returns The saved voice as a selectable workbench option.
 */
export declare function createClonedVoice(form: FormData, provider: SpeechProvider, signal: AbortSignal): Promise<CloneVoice | FishVoice>;
/**
 * Load the saved voice library from Qwen.
 * @param signal - Cancels the request when the dialog closes.
 * @returns Saved clone names and IDs.
 */
export declare function listClonedVoices(signal: AbortSignal): Promise<readonly CloneVoice[]>;
/**
 * Load the Fish Audio workspace's voices.
 * @param signal - Cancels the request when the workbench closes.
 * @returns Cloud voice identifiers, names and training state.
 */
export declare function listFishVoices(signal: AbortSignal): Promise<readonly FishVoice[]>;
/**
 * Rename or delete a clone from the selected library.
 * @param change - Operation and saved clone ID.
 * @param provider - The owner of the clone.
 * @param signal - Cancels the wait for a response when the workbench closes.
 */
export declare function editClonedVoice(change: VoiceEdit, provider: SpeechProvider, signal: AbortSignal): Promise<void>;
/**
 * Read one renderer job's progress or finished video.
 * @param id - acknowledged job to read.
 * @param signal - cancels the status request.
 * @returns Progress or settled result.
 */
export declare function getJob(id: JobId, signal: AbortSignal): Promise<Job>;
