/** Capture a local microphone recording in a container accepted by Qwen. */
import { maxVoiceAudioBytes } from '../protocol.ts'

/** Capture failures surfaced through the workbench's localized messages. */
export class VoiceRecordingError extends Error {
  /** @param code - Reason recording could not produce a usable audio file. */
  constructor(readonly code: 'microphoneUnavailable' | 'microphoneDenied' | 'microphoneMissing'
    | 'recordingFailed' | 'recordingEmpty' | 'voiceAudioTooLarge') {
    super(code)
  }
}

const formats = new Map([
  ['audio/webm', 'webm'],
  ['audio/mp4', 'm4a'],
  ['audio/ogg', 'ogg'],
])
const preferredTypes = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']

/**
 * Acquire a microphone and capture until the caller stops or cancels.
 * @param signal - cancels capture and releases any microphone grant, including a late grant.
 * @param started - receives the stop action once MediaRecorder is running.
 * @returns A bounded audio file, with the microphone released before delivery.
 */
export async function recordVoice(signal: AbortSignal, started: (stop: () => void) => void): Promise<File> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new VoiceRecordingError('microphoneUnavailable')
  }
  signal.throwIfAborted()
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch (error) {
    if (error instanceof DOMException) {
      if (error.name === 'NotAllowedError' || error.name === 'SecurityError') throw new VoiceRecordingError('microphoneDenied')
      if (error.name === 'NotFoundError') throw new VoiceRecordingError('microphoneMissing')
    }
    throw error
  }

  const listeners = new AbortController()
  const tracks = stream.getTracks()
  let recorder: MediaRecorder | undefined
  try {
    signal.throwIfAborted()
    const mimeType = preferredTypes.find(type => MediaRecorder.isTypeSupported(type))
    const capture = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
    recorder = capture
    const options = { signal: listeners.signal }
    return await new Promise<File>((resolve, reject) => {
      const chunks: Blob[] = []
      let bytes = 0
      signal.addEventListener('abort', () => reject(signal.reason), options)
      capture.addEventListener('dataavailable', event => {
        if (event.data.size === 0) return
        bytes += event.data.size
        if (bytes > maxVoiceAudioBytes) {
          reject(new VoiceRecordingError('voiceAudioTooLarge'))
          return
        }
        chunks.push(event.data)
      }, options)
      const interrupted = (): void => reject(new VoiceRecordingError('recordingFailed'))
      for (const track of tracks) track.addEventListener('ended', interrupted, options)
      capture.addEventListener('error', interrupted, options)
      capture.addEventListener('stop', () => {
        if (bytes === 0) {
          reject(new VoiceRecordingError('recordingEmpty'))
          return
        }
        const type = chunks[0]?.type || capture.mimeType
        const extension = formats.get(type.split(';')[0] ?? '')
        if (!extension) {
          reject(new VoiceRecordingError('recordingFailed'))
          return
        }
        resolve(new File(chunks, 'reference-recording.' + extension, { type }))
      }, options)
      capture.start(1000)
      started(() => {
        try {
          if (capture.state !== 'inactive') capture.stop()
        } catch (error) {
          reject(error)
        }
      })
    })
  } finally {
    listeners.abort()
    try {
      if (recorder && recorder.state !== 'inactive') recorder.stop()
    } finally {
      for (const track of tracks) track.stop()
    }
  }
}
