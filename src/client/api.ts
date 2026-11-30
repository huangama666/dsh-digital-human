/** Same-origin browser calls to the workbench's authenticated Host routes. */
import { cloneVoicesPath, editVoicePath, exampleReferencePath, fishFailureCodes, fishPresetsPath, fishPreviewPath, isFishPreviewId,
  isJobId, jobsPath, setupPath, statusPath, voicePath, type CloneVoice, type Expression, type FailureCode,
  type FishPreset, type FishPreviewId, type FishSettings, type FishVoice, type Job, type JobId, type Setup,
  type SpeechProvider, type Voice, type VoiceEdit } from '../protocol.ts'

/** A localized request failure. */
export class WorkbenchError extends Error {
  /** @param code - Copy key corresponding to the failure. */
  constructor(readonly code: FailureCode | 'sessionExpired' | 'submitUnknown') { super(code) }
}

const codes = new Set(['invalidInput', 'invalidMedia', 'uploadTooLarge', 'notReady', 'expressiveUnavailable',
  'invalidVoice', 'unavailable', 'missingJob', 'invalidResponse', 'engineBusy',
  'invalidVoiceFields', 'invalidVoiceAudio', 'voiceAudioTooLarge', 'voiceSaveUnknown',
  'invalidVoiceName', 'voiceMissing', 'voiceInUse', 'voiceChangeUnknown', ...fishFailureCodes])

async function request(path: string, signal: AbortSignal, body?: object): Promise<Response> {
  const endpoint = path.split('?')[0]
  const uncertain = endpoint === voicePath ? 'voiceSaveUnknown' : endpoint === editVoicePath ? 'voiceChangeUnknown'
    : path === fishPreviewPath ? 'fishUnavailable' : path === fishPresetsPath ? 'fishPresetSaveUnknown' : 'submitUnknown'
  const payload = body instanceof FormData ? { body } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
  let response: Response
  try {
    response = await fetch(path, {
      signal, cache: 'no-store', credentials: 'same-origin',
      ...(body && { method: 'POST', ...payload }),
    })
  } catch (error) {
    if (signal.aborted) throw error
    throw new WorkbenchError(body ? uncertain : 'unavailable')
  }
  if (!response.ok) {
    const failure: { error?: unknown } = await response.json().catch(() => ({}))
    if (typeof failure?.error === 'string' && codes.has(failure.error)) {
      if (body && failure.error === 'unavailable') throw new WorkbenchError(uncertain)
      throw new WorkbenchError(failure.error as FailureCode)
    }
    if (response.status === 401 || response.status === 403) throw new WorkbenchError('sessionExpired')
    throw new WorkbenchError(body ? uncertain : 'unavailable')
  }
  return response
}

function voiceEndpoint(path: string, provider: SpeechProvider): string {
  return provider === 'fish' ? path + '?provider=fish' : path
}

/**
 * Check renderer readiness and load its voice list.
 * @param signal - cancels the request when the workbench closes.
 * @returns Current readiness and configuration.
 */
export async function loadSetup(signal: AbortSignal): Promise<Setup> {
  return (await request(setupPath, signal)).json()
}

/**
 * Load the configured example's reference so that it can be reused for generation.
 * @param name - Filename supplied by the workbench setup response.
 * @param signal - Cancels the download when the reference changes or the workbench closes.
 * @returns The image as a selectable reference file.
 */
export async function loadExampleReference(name: string, signal: AbortSignal): Promise<File> {
  const image = await (await request(exampleReferencePath, signal)).blob()
  return new File([image], name, { type: image.type })
}

/**
 * Submit one local render.
 * @param text - script read by the selected voice.
 * @param voice - Qwen voice selection or a completed Fish Audio preview ID.
 * @param expression - requested expression preset.
 * @param file - reference image or first-frame video.
 * @param signal - cancels submission before acknowledgement.
 * @returns The job identifier acknowledged by the renderer.
 */
export async function submitJob(
  text: string, voice: Voice | FishPreviewId, expression: Expression, file: File, signal: AbortSignal,
): Promise<JobId> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  signal.throwIfAborted()
  const response = await request(jobsPath, signal, {
    text, expression, media: btoa(binary),
    ...(typeof voice === 'string' ? { previewId: voice } : { voice: voice.id, voiceKind: voice.kind }),
  })
  const result: { id?: unknown } = await response.json()
  if (!isJobId(result.id)) throw new WorkbenchError('submitUnknown')
  return result.id
}

/**
 * Generate a complete Fish Audio preview for the given script and settings.
 * @param text - Script read aloud.
 * @param settings - Fish Audio model, voice and delivery settings.
 * @param signal - Cancels the browser's wait for the preview.
 * @returns The ID used by the audio player, preset save and render request.
 */
export async function previewFish(text: string, settings: FishSettings, signal: AbortSignal): Promise<FishPreviewId> {
  const result: unknown = await (await request(fishPreviewPath, signal, { text, settings })).json()
  if (typeof result !== 'object' || result === null || !('id' in result) || !isFishPreviewId(result.id)) {
    throw new WorkbenchError('invalidResponse')
  }
  return result.id
}

/**
 * Read the saved Fish Audio settings.
 * @param signal - Cancels the list request.
 * @returns Named presets in display order.
 */
export async function listFishPresets(signal: AbortSignal): Promise<readonly FishPreset[]> {
  return await (await request(fishPresetsPath, signal)).json() as readonly FishPreset[]
}

/**
 * Save the settings attached to a completed preview.
 * @param name - Display name, also used to update an existing preset.
 * @param previewId - ID of the preview used to evaluate these settings.
 * @param signal - Cancels the wait for acknowledgement.
 * @returns The updated preset list.
 */
export async function saveFishPreset(name: string, previewId: FishPreviewId, signal: AbortSignal): Promise<readonly FishPreset[]> {
  return await (await request(fishPresetsPath, signal, { name, previewId })).json() as readonly FishPreset[]
}

/**
 * Save a reference recording and transcript with the selected speech provider.
 * @param form - Voice display name, verbatim transcript and audio file.
 * @param provider - Store the clone with Qwen or Fish Audio.
 * @param signal - Cancels the request when the workbench closes.
 * @returns The saved voice as a selectable workbench option.
 */
export async function createClonedVoice(form: FormData, provider: SpeechProvider, signal: AbortSignal): Promise<CloneVoice | FishVoice> {
  return await (await request(voiceEndpoint(voicePath, provider), signal, form)).json() as CloneVoice | FishVoice
}

/**
 * Load the saved voice library from Qwen.
 * @param signal - Cancels the request when the dialog closes.
 * @returns Saved clone names and IDs.
 */
export async function listClonedVoices(signal: AbortSignal): Promise<readonly CloneVoice[]> {
  return (await request(cloneVoicesPath, signal)).json()
}

/**
 * Load the Fish Audio workspace's voices.
 * @param signal - Cancels the request when the workbench closes.
 * @returns Cloud voice identifiers, names and training state.
 */
export async function listFishVoices(signal: AbortSignal): Promise<readonly FishVoice[]> {
  return await (await request(voiceEndpoint(cloneVoicesPath, 'fish'), signal)).json() as readonly FishVoice[]
}

/**
 * Rename or delete a clone from the selected library.
 * @param change - Operation and saved clone ID.
 * @param provider - The owner of the clone.
 * @param signal - Cancels the wait for a response when the workbench closes.
 */
export async function editClonedVoice(change: VoiceEdit, provider: SpeechProvider, signal: AbortSignal): Promise<void> {
  await request(voiceEndpoint(editVoicePath, provider), signal, change)
}

/**
 * Read one renderer job's progress or finished video.
 * @param id - acknowledged job to read.
 * @param signal - cancels the status request.
 * @returns Progress or settled result.
 */
export async function getJob(id: JobId, signal: AbortSignal): Promise<Job> {
  return (await request(statusPath + '?id=' + id, signal)).json()
}
