/** Mount the optional LTX-2.5 workbench and its migrated local runtime. */
import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { access, mkdir, readFile, stat } from 'node:fs/promises'
import { basename, delimiter, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import type { SubprocessHandle } from '@deepseek-ai/dsh-subprocess'
import z from '@deepseek-ai/schemastery'
import { cloneVoicesPath, editVoicePath, exampleReferencePath, fishAudioPath, fishCredentialRef, fishPresetsPath, fishPreviewPath,
  isJobId, jobsPath, maxScriptLength, setupPath, statusPath,
  videoPath, voicePath } from './protocol.ts'
import { createRoutes, type Limits } from './routes.ts'
import { readPort } from './worker.ts'

/** Loader entry and plugin inventory identity. */
export const name = 'digital-human'
/** Host services that own credentials, authenticated routing and child process ranges. */
export const inject = ['connection', 'credentials', 'subprocess']

/** Deployment configuration for the migrated LTX-2.5 and Qwen runtimes. */
export interface Config extends Limits {
  /** Absolute runtime and data directory. Defaults to digital-human in the current Harness home. */
  readonly runtimeDirectory?: string
  /** Executable search path for FFmpeg and Python child utilities. */
  readonly runtimePath: string
  /** Deadline for both private listeners to start. */
  readonly startupTimeoutMs: number
  /** Time to exit before the subprocess provider escalates termination. */
  readonly graceMs: number
  /** Deadline for preparing one Fish Audio preview, including segmentation. */
  readonly fishPreviewTimeoutMs: number
  /** Maximum native video edge, rounded down to LTX's 64-pixel grid. */
  readonly renderMaxEdge: number
  /** Native video pixel budget; larger canvases use more GPU memory and time. */
  readonly renderMaxPixels: number
  /** Optional local reference and completed render used when opening an empty workbench. */
  readonly defaultExample?: {
    readonly referenceFile: string
    readonly script: string
    readonly voiceId: string
    readonly jobId: string
  } | null
}

/** Validate the optional runtime location and resource limits. */
export const Config: z<Config> = z.object({
  runtimeDirectory: z.string(),
  runtimePath: z.string().default(['/opt/homebrew/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(delimiter)),
  startupTimeoutMs: z.number().step(1).min(1000).max(120_000).default(30_000),
  requestTimeoutMs: z.number().step(1).min(1000).max(300_000).default(60_000),
  fishPreviewTimeoutMs: z.number().step(1).min(1000).max(900_000).default(300_000),
  renderMaxEdge: z.number().step(64).min(256).max(2048).default(1024),
  renderMaxPixels: z.number().step(1).min(256 * 256).max(2048 * 2048).default(768 * 768),
  defaultExample: z.union([z.object({
    referenceFile: z.string().pattern(/\.(png|jpe?g)$/i).required(),
    script: z.string().pattern(/\S/u).max(maxScriptLength).required(),
    voiceId: z.string().pattern(/\S/u).required(),
    jobId: z.string().pattern(/^[a-f0-9]{32}$/u).required(),
  }), z.const(null)]),
  maxUploadBytes: z.number().step(1).min(1).max(32 * 1024 * 1024).default(10 * 1024 * 1024),
  graceMs: z.number().step(1).min(100).max(30_000).default(3_000),
})

/**
 * Start the migrated voice and render workers and expose owner-only routes.
 * Unload cancels unfinished generation, waits for both process ranges and
 * keeps finished MP4 files in the project output directory.
 * @param ctx - Host context owning the routes and process lifetime.
 * @param config - validated deployment paths and resource limits.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const root = config.runtimeDirectory ?? dshHomePath('digital-human')
  if (!isAbsolute(root)) throw new Error('digital-human: runtimeDirectory must be an absolute path')
  const scripts = fileURLToPath(new URL('../runtime/', import.meta.url))
  const engine = join(root, 'hey-gen', 'musetalk-mac')
  const qwen = join(root, 'qwen-tts')
  const output = join(root, 'hey-gen', 'outputs')
  const enginePython = join(engine, '.venv', 'bin', 'python')
  const qwenPython = join(qwen, '.venv', 'bin', 'python')
  const initializing = await stat(join(root, '.dsh-runtime-init-v1')).catch(error => {
    if (!isMissingFile(error)) throw error
    return undefined
  })
  try {
    await Promise.all([access(enginePython, constants.X_OK), access(qwenPython, constants.X_OK),
      access(join(engine, 'local_ltx.py')), access(join(qwen, 'server.py')),
      ...(initializing ? [access(join(root, '.dsh-runtime-ready-v1'))] : []),
    ])
  } catch (error) {
    if (!isMissingFile(error)) throw error
    const quote = (path: string) => "'" + path.replaceAll("'", "'\\''") + "'"
    const initializeCommand = 'python3 ' + quote(join(scripts, 'init-runtime.py')) + ' --root ' + quote(root)
    ctx.effect(() => ctx.connection.fetch.register({
      path: setupPath, methods: ['GET'], requestBody: 'buffered',
      fetch: async () => Response.json({ direct: false, expressive: false, voices: [], fish: false,
        maxUploadBytes: config.maxUploadBytes, initializeCommand }, { headers: { 'cache-control': 'no-store' } }),
    }), 'digital-human: first-run setup')
    return
  }
  const example = config.defaultExample ? await prepareExample(config.defaultExample, config.maxUploadBytes).catch(error => {
    if (!isMissingFile(error)) throw error
    return undefined
  }) : undefined
  await mkdir(output, { recursive: true })
  const lifetime = new AbortController()
  const startup = AbortSignal.any([lifetime.signal, AbortSignal.timeout(config.startupTimeoutMs)])
  const workers: SubprocessHandle[] = []
  const stop = async (): Promise<void> => {
    lifetime.abort()
    const settled = await Promise.allSettled(workers.map(worker => worker.waitForExit()))
    const failures: unknown[] = []
    for (const result of settled) {
      if (result.status === 'rejected') failures.push(result.reason)
    }
    if (failures.length) throw new AggregateError(failures, 'digital-human: could not confirm all worker processes stopped')
  }
  ctx.effect(() => stop, 'digital-human: local workers')
  const ttsKey = randomBytes(32).toString('hex')
  const renderToken = randomBytes(32).toString('hex')
  const env = {
    PATH: config.runtimePath,
    HF_HUB_CACHE: join(root, 'huggingface', 'hub'),
    HF_HUB_OFFLINE: '1',
    HF_HUB_DISABLE_XET: '1',
    NO_PROXY: '*',
    no_proxy: '*',
  }
  async function launch(python: string, script: string, cwd: string, options: Record<string, string>): Promise<number> {
    const worker = ctx.subprocess.spawn({
      argv: [python, '-B', '-u', join(scripts, script)], cwd, env: { ...env, ...options },
      stdio: { stdin: 'ignore', stdout: 'pipe', stderr: 'inherit' }, graceMs: config.graceMs, signal: lifetime.signal,
    })
    workers.push(worker)
    return readPort(worker, startup)
  }
  try {
    const voicePort = await launch(qwenPython, 'qwen.py', qwen, {
      DSH_AVATAR_QWEN: qwen, DSH_AVATAR_TTS_KEY: ttsKey,
    })
    const voiceEndpoint = new URL(`http://127.0.0.1:${String(voicePort)}/${ttsKey}/`)
    const renderNoProxy = [process.env.no_proxy ?? process.env.NO_PROXY, '127.0.0.1', 'localhost'].filter(Boolean).join(',')
    const port = await launch(enginePython, 'render.py', engine, {
      DSH_AVATAR_ENGINE: engine, DSH_AVATAR_OUTPUT: output, DSH_AVATAR_RENDER_TOKEN: renderToken,
      QWEN_TTS_ENDPOINT: voiceEndpoint.href, NO_PROXY: renderNoProxy, no_proxy: renderNoProxy,
      DSH_AVATAR_FISH_PRESETS: join(root, 'fish-audio.sqlite'), DSH_AVATAR_FISH_TIMEOUT: String(config.fishPreviewTimeoutMs / 1000),
      DSH_AVATAR_RENDER_MAX_EDGE: String(config.renderMaxEdge), DSH_AVATAR_RENDER_MAX_PIXELS: String(config.renderMaxPixels),
    })
    const ref = credentialRef(fishCredentialRef)
    const routes = createRoutes(new URL(`http://127.0.0.1:${String(port)}`), voiceEndpoint, config, lifetime.signal, renderToken,
      fetch, async () => (await ctx.credentials.resolve(ref))?.value.trim(), example)
    ctx.connection.fetch.register({ path: setupPath, methods: ['GET'], requestBody: 'buffered', fetch: routes.setup })
    if (example) ctx.connection.fetch.register({ path: exampleReferencePath, methods: ['GET'], requestBody: 'buffered', fetch: routes.exampleReference })
    ctx.connection.fetch.register({ path: cloneVoicesPath, methods: ['GET'], requestBody: 'buffered', fetch: routes.listClones })
    ctx.connection.fetch.register({ path: editVoicePath, methods: ['POST'], requestBody: 'streaming', fetch: routes.editVoice })
    ctx.connection.fetch.register({ path: voicePath, methods: ['POST'], requestBody: 'streaming', fetch: routes.createVoice })
    ctx.connection.fetch.register({ path: jobsPath, methods: ['POST'], requestBody: 'streaming', fetch: routes.submit })
    ctx.connection.fetch.register({ path: statusPath, methods: ['GET'], requestBody: 'buffered', fetch: routes.status })
    ctx.connection.fetch.register({ path: videoPath, methods: ['GET'], requestBody: 'buffered', fetch: routes.video })
    ctx.connection.fetch.register({ path: fishPreviewPath, methods: ['POST'], requestBody: 'streaming', fetch: routes.previewFish })
    ctx.connection.fetch.register({ path: fishAudioPath, methods: ['GET'], requestBody: 'buffered', fetch: routes.fishAudio })
    ctx.connection.fetch.register({ path: fishPresetsPath, methods: ['GET', 'POST'], requestBody: 'buffered', fetch: routes.fishPresets })
  } catch (error) {
    await stop()
    throw new Error('digital-human: local runtime failed to start. Check the migrated Python environments and worker logs', { cause: error })
  }
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')
}

async function prepareExample(config: NonNullable<Config['defaultExample']>, limit: number) {
  const { referenceFile, jobId, script, voiceId } = config
  if (!isAbsolute(referenceFile) || !isJobId(jobId)) {
    throw new Error('digital-human: the default example requires an absolute referenceFile and a completed jobId')
  }
  const metadata = await stat(referenceFile)
  if (!metadata.isFile() || !metadata.size || metadata.size > limit) {
    throw new Error('digital-human: the default example reference must be an image within the upload limit')
  }
  const bytes = await readFile(referenceFile)
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  const jpeg = bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
  const referenceName = basename(referenceFile)
  const isPng = /\.png$/i.test(referenceName)
  if (bytes.length > limit || !(isPng ? png : jpeg)) {
    throw new Error('digital-human: the default example reference must be a PNG or JPEG within the upload limit')
  }
  return { details: { referenceName, script, voiceId, jobId }, reference: new Blob([bytes], { type: isPng ? 'image/png' : 'image/jpeg' }) }
}
