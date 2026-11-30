/** Capture failures surfaced through the workbench's localized messages. */
export declare class VoiceRecordingError extends Error {
    readonly code: 'microphoneUnavailable' | 'microphoneDenied' | 'microphoneMissing' | 'recordingFailed' | 'recordingEmpty' | 'voiceAudioTooLarge';
    /** @param code - Reason recording could not produce a usable audio file. */
    constructor(code: 'microphoneUnavailable' | 'microphoneDenied' | 'microphoneMissing' | 'recordingFailed' | 'recordingEmpty' | 'voiceAudioTooLarge');
}
/**
 * Acquire a microphone and capture until the caller stops or cancels.
 * @param signal - cancels capture and releases any microphone grant, including a late grant.
 * @param started - receives the stop action once MediaRecorder is running.
 * @returns A bounded audio file, with the microphone released before delivery.
 */
export declare function recordVoice(signal: AbortSignal, started: (stop: () => void) => void): Promise<File>;
