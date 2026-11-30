/** Owner-only HTTP requests and responses for the digital-human workbench. */
import type { Branded } from '@deepseek-ai/dsh-brand'

/** Endpoint for engine readiness and local voice choices. */
export const setupPath = '/api/digital-human/setup'
/** Endpoint for the configured example's reference image. */
export const exampleReferencePath = '/api/digital-human/example-reference'
/** Endpoint for creating a local cloned voice from a reference recording. */
export const voicePath = '/api/digital-human/voices'
/** Endpoint for listing saved clones independently of video readiness. */
export const cloneVoicesPath = '/api/digital-human/clone-voices'
/** Endpoint for renaming or deleting a saved clone. */
export const editVoicePath = '/api/digital-human/edit-voice'

/** Opaque identifier issued by the local voice store. */
export type CloneVoiceId = Branded<'digital-human-clone-voice'>

/**
 * Check whether a value identifies a saved clone.
 * @param value - Identifier read from an HTTP request or voice listing.
 * @returns Whether the value is safe to use in the clone path.
 */
export function isCloneVoiceId(value: unknown): value is CloneVoiceId {
  return typeof value === 'string' && /^[a-f0-9]{12}$/.test(value)
}

/** Display metadata for a clone that can be renamed or deleted. */
export type CloneVoice = Voice & { readonly id: CloneVoiceId; readonly kind: 'clone' }

/** The speech provider used when creating or managing a clone. */
export type SpeechProvider = 'qwen' | 'fish'
/** An opaque identifier assigned by the Fish Audio voice service. */
export type FishVoiceId = Branded<'digital-human-fish-voice'>
/** Owned Fish Audio clone and its current readiness. */
export interface FishVoice {
  readonly id: FishVoiceId
  readonly label: string
  readonly kind: 'fishClone'
  readonly state: 'processing' | 'trained' | 'failed'
}

/**
 * Check an opaque Fish Audio voice identifier before passing it in a URL.
 * @param value - Untrusted identifier.
 * @returns Whether it is a safe identifier.
 */
export function isFishVoiceId(value: unknown): value is FishVoiceId {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
}

/**
 * Check a Fish Audio model ID or a saved local reference selection.
 * @param value - The selection entered or restored from a preset.
 * @returns Whether Fish Audio can resolve this selection.
 */
export function isFishVoiceSelection(value: unknown): value is string {
  return isFishVoiceId(value) || typeof value === 'string' && /^local:[a-f0-9]{12}$/.test(value)
}

/** A mutation of one saved clone. */
export type VoiceEdit =
  | { readonly kind: 'rename'; readonly id: CloneVoiceId | FishVoiceId; readonly label: string }
  | { readonly kind: 'delete'; readonly id: CloneVoiceId | FishVoiceId }

/** Audio limit imposed by the Qwen voice store. */
export const maxVoiceAudioBytes = 20 * 1024 * 1024
/** Maximum display name length in UTF-16 code units. */
export const maxVoiceNameLength = 80
/** Maximum reference transcript length in UTF-16 code units. */
export const maxVoiceTranscriptLength = 4000
/** Filename extensions accepted by the Qwen voice store. */
export const voiceAudioExtensions = ['wav', 'mp3', 'm4a', 'flac', 'webm', 'ogg', 'mp4', 'caf'] as const

/**
 * Check the recording format declared by its filename.
 * @param name - Uploaded filename without a directory.
 * @returns Whether the Qwen voice store accepts the declared format.
 */
export function isVoiceAudioName(name: string): boolean {
  return !/[\/\\]/u.test(name) && voiceAudioExtensions.some(extension => name.toLowerCase().endsWith('.' + extension))
}
/** Endpoint for submitting a render. */
export const jobsPath = '/api/digital-human/jobs'
/** Endpoint for looking up a render by its opaque identifier. */
export const statusPath = '/api/digital-human/status'
/** Endpoint that streams the completed MP4 to the authenticated browser. */
export const videoPath = '/api/digital-human/video'
/** Create a Fish Audio preview. */
export const fishPreviewPath = '/api/digital-human/fish-preview'
/** Stream a completed Fish Audio preview by ID. */
export const fishAudioPath = '/api/digital-human/fish-audio'
/** List and save named Fish Audio presets on this installation. */
export const fishPresetsPath = '/api/digital-human/fish-presets'
/** Reference shared by the DSH Settings section and the preview route. */
export const fishCredentialRef = 'FISH_AUDIO_API_KEY'
/** Largest script accepted by the workbench, in UTF-16 code units. */
export const maxScriptLength = 4000

/** Supported hosted Fish Audio models with inline emotion cues. */
export const fishModels = ['s2.1-pro', 's2.1-pro-free', 's2-pro'] as const
/** Fish Audio settings resolved for each independent speech segment. */
export interface FishSettings {
  readonly model: typeof fishModels[number]
  readonly referenceId: string
  readonly emotion: string
  readonly speed: number
  readonly temperature: number
  readonly topP: number
}
/** Named settings stored by the local renderer. */
export interface FishPreset {
  readonly name: string
  readonly settings: FishSettings
}
/** ID of a completed Fish Audio preview in the current renderer activation. */
export type FishPreviewId = Branded<'digital-human-fish-preview'>

/**
 * Check that a preview identifier can be used in the private renderer URL.
 * @param value - Untrusted request or response value.
 * @returns Whether it has the renderer-issued ID format.
 */
export function isFishPreviewId(value: unknown): value is FishPreviewId {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value)
}

/** Job identifier issued by the local renderer. */
export type JobId = Branded<'digital-human-job'>
/** The full-frame renderer's two expression modes. */
export type Expression = 'natural' | 'expressive'
/** A local voice choice with a label safe to display in the workbench. */
export interface Voice {
  readonly id: string
  readonly label: string
  readonly kind: 'builtin' | 'clone'
}
/** Editable starter inputs and the ID of their already rendered preview. */
export interface WorkbenchExample {
  readonly referenceName: string
  readonly script: string
  readonly voiceId: string
  readonly jobId: JobId
}
/** Readiness and current input limits. */
export interface Setup {
  /** Terminal command for initializing the current user's runtime on the Harness host. */
  readonly initializeCommand?: string
  readonly direct: boolean
  readonly expressive: boolean
  readonly maxUploadBytes: number
  readonly voices: readonly Voice[]
  readonly fish: boolean
  readonly example?: WorkbenchExample
}
/** Active progress stage reported by the full-frame renderer. */
export type Stage = 'queued' | 'avatar' | 'voice' | 'lipsync' | 'mux'
/** Render progress or a settled result available for download. */
export type Job =
  | { readonly status: 'queued' | 'running'; readonly stage: Stage; readonly progress: number }
  | { readonly status: 'failed'; readonly stage: 'failed'; readonly progress: number }
  | { readonly status: 'complete'; readonly stage: 'complete'; readonly progress: 100; readonly filename: string }

/** Localizable failures returned by the Host routes. */
export type FailureCode = 'invalidInput' | 'invalidMedia' | 'uploadTooLarge' | 'notReady' | 'expressiveUnavailable'
  | 'invalidVoice' | 'unavailable' | 'missingJob' | 'invalidResponse' | 'engineBusy'
  | 'invalidVoiceFields' | 'invalidVoiceAudio' | 'voiceAudioTooLarge' | 'voiceSaveUnknown'
  | 'invalidVoiceName' | 'voiceMissing' | 'voiceInUse' | 'voiceChangeUnknown' | FishFailureCode

/** Fish Audio failures safe to forward from the renderer. */
export const fishFailureCodes = ['fishNotConfigured', 'fishAuth', 'fishCredit', 'fishBusy', 'fishUnavailable',
  'fishVoice', 'fishInvalidSettings', 'fishPreviewMissing', 'fishPreviewStale', 'fishPreviewTooLong',
  'fishPresetSaveUnknown', 'fishPresetsUnavailable', 'fishClonePermission', 'fishVoiceLibraryFailed'] as const
/** Localizable failures for Fish Audio previews and presets. */
export type FishFailureCode = typeof fishFailureCodes[number]

/**
 * Validate an identifier before using it in a job URL.
 * @param value - engine response, URL parameter, or restored browser value.
 * @returns Whether the value is a renderer job identifier.
 */
export function isJobId(value: unknown): value is JobId {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
}
