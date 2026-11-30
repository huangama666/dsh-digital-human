/** Translate the local LTX renderer's API into the owner-only workbench protocol. */
import { Buffer } from 'node:buffer'
import { fishFailureCodes, isCloneVoiceId, isFishPreviewId, isFishVoiceId, isJobId, isVoiceAudioName, maxScriptLength,
  maxVoiceAudioBytes, maxVoiceNameLength, maxVoiceTranscriptLength, type CloneVoice, type FailureCode,
  type FishVoice, type Job, type Setup, type Stage, type Voice, type WorkbenchExample } from './protocol.ts'

/** Resource limits for individual requests and video results. */
export interface Limits {
  readonly requestTimeoutMs: number
  readonly maxUploadBytes: number
  /** Total deadline for a Fish Audio preview, which may make several cloud requests. */
  readonly fishPreviewTimeoutMs?: number
}

class RouteFailure extends Error {
  constructor(readonly code: FailureCode, readonly status: number) { super(code) }
}

function reply(body: object, status = 200): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {}
}

function fishVoiceOf(value: unknown): FishVoice {
  const { id, label, state } = record(value)
  if (!isFishVoiceId(id) || typeof label !== 'string' || (state !== 'trained' && state !== 'processing' && state !== 'failed')) {
    throw new RouteFailure('invalidResponse', 502)
  }
  return { id, label, state, kind: 'fishClone' }
}

async function readBody(
  source: Request | Response, limit: number, overflow: RouteFailure, invalid: RouteFailure, signal: AbortSignal,
): Promise<Buffer<ArrayBuffer>> {
  const reader = source.body?.getReader()
  if (!reader) throw invalid
  const chunks: Uint8Array[] = []
  let bytes = 0
  const cancel = (): void => {
    void reader.cancel().catch((_error) => {
      // The stream can already be closed by a transport abort.
    })
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    for (;;) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) {
        if (source instanceof Response) cancel()
        throw overflow
      }
      chunks.push(value)
    }
    return Buffer.concat(chunks, bytes)
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

async function readJson(
  source: Request | Response, limit: number, overflow: RouteFailure, invalid: RouteFailure, signal: AbortSignal,
): Promise<unknown> {
  const bytes = await readBody(source, limit, overflow, invalid, signal)
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch (_error) {
    // Untrusted payload could not be decoded as JSON.
    throw invalid
  }
}

async function voiceUpload(request: Request, signal: AbortSignal): Promise<FormData> {
  const invalidFields = new RouteFailure('invalidVoiceFields', 400)
  const oversized = new RouteFailure('voiceAudioTooLarge', 413)
  const contentType = request.headers.get('content-type')
  if (!contentType || contentType.split(';')[0]?.trim().toLowerCase() !== 'multipart/form-data') throw invalidFields
  const maxBodyBytes = maxVoiceAudioBytes + 32 * 1024
  if (Number(request.headers.get('content-length')) > maxBodyBytes) throw oversized
  const bytes = await readBody(request, maxBodyBytes, oversized, invalidFields, signal)
  let form: FormData
  try {
    form = await new Response(bytes, { headers: { 'content-type': contentType } }).formData()
  } catch (_error) {
    // The browser's multipart upload could not be parsed.
    throw invalidFields
  }
  const name = form.get('name')
  const transcript = form.get('reference_text')
  if (typeof name !== 'string' || !name.trim() || name.trim().length > maxVoiceNameLength
    || typeof transcript !== 'string' || !transcript.trim() || transcript.trim().length > maxVoiceTranscriptLength) {
    throw invalidFields
  }
  const audio = form.get('audio')
  if (!(audio instanceof File) || !audio.size || !isVoiceAudioName(audio.name)) {
    throw new RouteFailure('invalidVoiceAudio', 400)
  }
  if (audio.size > maxVoiceAudioBytes) throw oversized
  const upload = new FormData()
  upload.set('name', name.trim())
  upload.set('reference_text', transcript.trim())
  upload.set('audio', audio)
  return upload
}

function decodeMedia(media: unknown, maxUploadBytes: number): string {
  if (typeof media !== 'string' || media.length === 0 || media.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(media)) {
    throw new RouteFailure('invalidMedia', 400)
  }
  const bytes = Buffer.from(media, 'base64')
  if (bytes.length > maxUploadBytes) throw new RouteFailure('uploadTooLarge', 413)
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  const jpeg = bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
  const video = ['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(bytes.toString('ascii', 4, 8))
  if (!png && !jpeg && !video) throw new RouteFailure('invalidMedia', 400)
  return media
}

type LocalVoice = Voice & { readonly reference?: string }

function voicesOf(value: unknown): LocalVoice[] {
  const data = record(value)
  return (['builtin', 'clone'] as const).flatMap(kind => {
    const rows: unknown = data[kind === 'builtin' ? 'builtin' : 'clones']
    if (!Array.isArray(rows)) return []
    return rows.flatMap((row: unknown) => {
      const { id, label, name, reference_text: reference } = record(row)
      if (typeof id !== 'string' || !id) return []
      if (kind === 'clone' && typeof reference !== 'string') return []
      const display = kind === 'clone' ? name : label
      return [{ id, label: typeof display === 'string' && display ? display : id, kind,
        ...(typeof reference === 'string' && { reference }) }]
    })
  })
}

const runningStages = new Set<unknown>(['queued', 'avatar', 'voice', 'lipsync', 'mux'])
const fishRendererFailures = [...fishFailureCodes, 'invalidVoiceAudio', 'voiceAudioTooLarge',
  'invalidVoiceName', 'voiceSaveUnknown', 'voiceChangeUnknown', 'voiceMissing'] as const

function jobOf(value: unknown): Job {
  const { status, stage, progress, result } = record(value)
  if (status === 'complete') {
    const { output_name: filename } = record(result)
    const validName = typeof filename === 'string' && /^[^/\\\x00-\x1f]{1,180}\.mp4$/iu.test(filename)
    return { status, stage: 'complete', progress: 100, filename: validName ? filename : 'digital-human.mp4' }
  }
  if (typeof progress !== 'number' || !Number.isFinite(progress)) throw new RouteFailure('invalidResponse', 502)
  const percent = Math.max(0, Math.min(99, progress))
  if (status === 'failed') return { status, stage: status, progress: percent }
  if (status === 'queued' || status === 'running') {
    return { status, stage: runningStages.has(stage) ? stage as Stage : 'queued', progress: percent }
  }
  throw new RouteFailure('invalidResponse', 502)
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
export function createRoutes(
  endpoint: URL, voiceEndpoint: URL, limits: Limits, lifetime: AbortSignal, token: string,
  transport: typeof fetch, resolveFishKey: () => Promise<string | undefined>,
  example?: { readonly details: WorkbenchExample; readonly reference: Blob },
) {
  const invalidInput = new RouteFailure('invalidInput', 400)
  const uploadTooLarge = new RouteFailure('uploadTooLarge', 413)
  const invalidResponse = new RouteFailure('invalidResponse', 502)
  const missingJob = new RouteFailure('missingJob', 404)
  const notReady = new RouteFailure('notReady', 503)

  function fishFailure(response: Response): RouteFailure | undefined {
    const header = response.headers.get('x-avatar-fish-error')
    const code = fishRendererFailures.find(value => value === header)
    return code && !response.ok ? new RouteFailure(code, response.status) : undefined
  }

  async function upstream(path: string, signal: AbortSignal, body?: object, fishKey?: string): Promise<unknown> {
    const form = body instanceof FormData
    const response = await transport(new URL(path, endpoint), {
      signal, redirect: 'error',
      headers: { 'x-avatar-token': token, ...(body && !form && { 'content-type': 'application/json' }),
        ...(fishKey !== undefined && { 'x-avatar-fish-key': fishKey }) },
      ...(body && { method: 'POST', body: form ? body : JSON.stringify(body) }),
    })
    try {
      const providerFailure = fishFailure(response)
      if (providerFailure) throw providerFailure
      if (response.status === 422 && path.startsWith('/fish/')) throw new RouteFailure('fishInvalidSettings', 400)
      if (response.status === 404 && path.startsWith('/jobs/')) throw missingJob
      if (response.status === 404 && path === '/jobs' && body) throw new RouteFailure('invalidVoice', 400)
      if (response.status === 503 && body) throw notReady
      if (response.status === 409 && body) throw new RouteFailure('engineBusy', 409)
      if (!response.ok) throw new RouteFailure('unavailable', 502)
      return await readJson(response, 1024 * 1024, invalidResponse, invalidResponse, signal)
    } finally {
      if (!response.bodyUsed) await response.body?.cancel()
    }
  }

  function route(run: (request: Request, signal: AbortSignal) => Promise<Response>, timeoutMs = limits.requestTimeoutMs) {
    return async (request: Request): Promise<Response> => {
      const signal = AbortSignal.any([request.signal, lifetime, AbortSignal.timeout(timeoutMs)])
      try {
        signal.throwIfAborted()
        return await run(request, signal)
      } catch (error) {
        if (error instanceof RouteFailure) return reply({ error: error.code }, error.status)
        return reply({ error: 'unavailable' }, 503)
      }
    }
  }

  function jobId(request: Request) {
    const id = new URL(request.url).searchParams.get('id')
    if (!isJobId(id)) throw invalidInput
    return id
  }

  async function fishInput(request: Request, signal: AbortSignal, limit: number): Promise<Record<string, unknown>> {
    if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') throw invalidInput
    return record(await readJson(request, limit, invalidInput, invalidInput, signal))
  }

  async function fishKey(): Promise<string> {
    const key = await resolveFishKey()
    if (!key) throw new RouteFailure('fishNotConfigured', 409)
    if (!/^[!-~]{1,4096}$/.test(key)) throw new RouteFailure('fishAuth', 400)
    return key
  }

  function usesFish(request: Request): boolean {
    const provider = new URL(request.url).searchParams.get('provider')
    if (provider !== null && provider !== 'fish' && provider !== 'qwen') throw invalidInput
    return provider === 'fish'
  }

  return {
    setup: route(async (_request, signal) => {
      const health = record(await upstream('/health', signal))
      const direct = health.ltx_direct === true
      const voices = direct ? voicesOf(await upstream('/voices', signal)) : []
      return reply({
        direct, expressive: direct && health.ltx_expressive === true, maxUploadBytes: limits.maxUploadBytes,
        fish: Boolean(await resolveFishKey()),
        voices: voices.map(({ id, label, kind }) => ({ id, label, kind })),
        ...(example && { example: example.details }),
      } satisfies Setup)
    }),
    exampleReference: route(async () => example ? new Response(example.reference, {
      headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    }) : reply({ error: 'unavailable' }, 404)),
    listClones: route(async (request, signal) => {
      if (usesFish(request)) {
        const result = await upstream('/fish/voices', signal, undefined, await fishKey())
        if (!Array.isArray(result)) throw invalidResponse
        return reply(result.map(fishVoiceOf))
      }
      const response = await transport(new URL('api/voices', voiceEndpoint), { signal, redirect: 'error' })
      try {
        if (!response.ok) throw new RouteFailure('unavailable', 502)
        const data = await readJson(response, 1024 * 1024, invalidResponse, invalidResponse, signal)
        return reply(voicesOf(data).flatMap(({ id, label, kind }): CloneVoice[] =>
          kind === 'clone' && isCloneVoiceId(id) ? [{ id, label, kind }] : []))
      } finally {
        if (!response.bodyUsed) await response.body?.cancel()
      }
    }),
    editVoice: route(async (request, signal) => {
      if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') throw invalidInput
      const { kind, id, label } = record(await readJson(request, 1024, invalidInput, invalidInput, signal))
      if (typeof id !== 'string' || (kind !== 'rename' && kind !== 'delete')) throw invalidInput
      const name = typeof label === 'string' ? label.trim() : ''
      if (kind === 'rename' && (!name || name.length > maxVoiceNameLength)) {
        throw new RouteFailure('invalidVoiceName', 400)
      }
      if (usesFish(request)) {
        if (!isFishVoiceId(id)) throw invalidInput
        await upstream('/fish/edit-voice', signal, { id, kind, name }, await fishKey())
        return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
      }
      if (!isCloneVoiceId(id)) throw invalidInput
      const unknown = new RouteFailure('voiceChangeUnknown', 502)
      try {
        const response = kind === 'delete'
          ? await transport(new URL('voices/' + id, endpoint), {
            method: 'DELETE', signal, headers: { 'x-avatar-token': token }, redirect: 'error',
          })
          : await transport(new URL('api/voices/' + id, voiceEndpoint), {
            method: 'PATCH', signal, headers: { 'content-type': 'application/json' }, redirect: 'error',
            body: JSON.stringify({ name }),
          })
        await response.body?.cancel()
        if (response.status === 404) throw new RouteFailure('voiceMissing', 404)
        if (response.status === 409 && kind === 'delete') throw new RouteFailure('voiceInUse', 409)
        if (response.status !== 204) throw unknown
        return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        // A lost acknowledgement can follow a committed change.
        if (error instanceof RouteFailure) throw error
        throw unknown
      }
    }),
    createVoice: route(async (request, signal) => {
      const body = await voiceUpload(request, signal)
      signal.throwIfAborted()
      if (usesFish(request)) {
        const key = await fishKey()
        try {
          return reply(fishVoiceOf(await upstream('/fish/voices', signal, body, key)), 201)
        } catch (error) {
          if (error instanceof RouteFailure && error.code !== 'unavailable' && error.code !== 'invalidResponse') throw error
          throw new RouteFailure('voiceSaveUnknown', 502)
        }
      }
      const unknown = new RouteFailure('voiceSaveUnknown', 502)
      try {
        const response = await transport(new URL('api/voices', voiceEndpoint), {
          method: 'POST', signal, body, redirect: 'error',
        })
        try {
          if (response.status === 400 || response.status === 422) throw new RouteFailure('invalidVoiceAudio', 400)
          if (response.status !== 201) throw unknown
          const { id, name: label, kind } = record(await readJson(response, 64 * 1024, unknown, unknown, signal))
          if (!isCloneVoiceId(id) || typeof label !== 'string' || kind !== 'clone') throw unknown
          return reply({ id, label, kind } satisfies Voice, 201)
        } finally {
          if (!response.bodyUsed) await response.body?.cancel()
        }
      } catch (error) {
        // The voice store may commit the recording before an acknowledgement is lost.
        if (error instanceof RouteFailure) throw error
        throw unknown
      }
    }, limits.fishPreviewTimeoutMs),
    previewFish: route(async (request, signal) => {
      const input = await fishInput(request, signal, 32 * 1024)
      const result = record(await upstream('/fish/preview', signal, input, await fishKey()))
      if (!isFishPreviewId(result.id)) throw invalidResponse
      return reply({ id: result.id }, 201)
    }, limits.fishPreviewTimeoutMs),
    fishAudio: route(async (request, signal) => {
      const id = new URL(request.url).searchParams.get('id')
      if (!isFishPreviewId(id)) throw invalidInput
      const response = await transport(new URL('/fish/preview/' + id, endpoint), {
        signal, redirect: 'error', headers: { 'x-avatar-token': token },
      })
      if (!response.ok || response.headers.get('content-type') !== 'audio/wav') {
        await response.body?.cancel()
        throw fishFailure(response) ?? invalidResponse
      }
      const contentLength = response.headers.get('content-length')
      return new Response(response.body, { headers: {
        'content-type': 'audio/wav', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
        ...(contentLength && { 'content-length': contentLength }),
      } })
    }),
    fishPresets: route(async (request, signal) => {
      const input = request.method === 'POST' ? await fishInput(request, signal, 4 * 1024) : undefined
      const presets = await upstream('/fish/presets', signal, input)
      if (!Array.isArray(presets)) throw invalidResponse
      return reply(presets)
    }),
    submit: route(async (request, signal) => {
      if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') throw invalidInput
      const maxBodyBytes = Math.ceil(limits.maxUploadBytes / 3) * 4 + 32 * 1024
      if (Number(request.headers.get('content-length')) > maxBodyBytes) throw uploadTooLarge
      const { text, voice, voiceKind, media, previewId, expression = 'natural' } = record(
        await readJson(request, maxBodyBytes, uploadTooLarge, invalidInput, signal),
      )
      if (typeof text !== 'string' || !text.trim() || text.length > maxScriptLength
        || (expression !== 'natural' && expression !== 'expressive')
        || (voiceKind !== undefined && voiceKind !== 'builtin' && voiceKind !== 'clone')) throw invalidInput
      if (previewId === undefined ? typeof voice !== 'string'
        : !isFishPreviewId(previewId) || voice !== undefined || voiceKind !== undefined) throw invalidInput
      const video_b64 = decodeMedia(media, limits.maxUploadBytes)
      const health = record(await upstream('/health', signal))
      if (health.ltx_direct !== true) throw notReady
      if (expression === 'expressive' && health.ltx_expressive !== true) throw new RouteFailure('expressiveUnavailable', 409)
      const localVoice = previewId === undefined
        ? voicesOf(await upstream('/voices', signal))
          .find(candidate => candidate.id === voice && (voiceKind === undefined || candidate.kind === voiceKind))
        : undefined
      if (previewId === undefined && !localVoice) throw new RouteFailure('invalidVoice', 400)
      const result = record(await upstream('/jobs', signal, {
        text: text.trim(), video_b64, engine: 'ltx_direct', expression,
        ...(previewId !== undefined && { preview_id: previewId }),
        ...(localVoice && { avatar_key: 'harness', voice_id: localVoice.id, language: 'Chinese' }),
        ...(localVoice?.kind === 'clone' && { voice_profile: localVoice.id, reference_text: localVoice.reference }),
      }))
      if (!isJobId(result.job_id)) throw invalidResponse
      return reply({ id: result.job_id }, 202)
    }),
    status: route(async (request, signal) => {
      const id = jobId(request)
      return reply(jobOf(await upstream('/jobs/' + id, signal)))
    }),
    video: route(async (request, signal) => {
      const id = jobId(request)
      const range = request.headers.get('range')
      const response = await transport(new URL('/jobs/' + id + '/video', endpoint), {
        signal, redirect: 'error',
        headers: { 'x-avatar-token': token, ...(range === null ? {} : { range }) },
      })
      if (response.status === 416) {
        const contentRange = response.headers.get('content-range')
        await response.body?.cancel()
        return new Response(null, { status: 416, ...(contentRange && { headers: { 'content-range': contentRange } }) })
      }
      if (!response.ok || response.headers.get('content-type') !== 'video/mp4') {
        await response.body?.cancel()
        if (response.status === 404) throw missingJob
        throw invalidResponse
      }
      const headers = new Headers({
        'content-type': 'video/mp4', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      })
      for (const header of ['accept-ranges', 'content-length', 'content-range']) {
        const value = response.headers.get(header)
        if (value !== null) headers.set(header, value)
      }
      return new Response(response.body, { status: response.status, headers })
    }),
  }
}
