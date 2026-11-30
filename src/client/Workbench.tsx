/** Local render form, cancellable progress polling and streamed MP4 preview. */
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { Button, IconDownloadOutlineRegular, IconPlayOutlineRegular, IconPlusOutlineRegular, IconUserOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { isJobId, maxScriptLength, videoPath, type CloneVoice, type Expression, type FishVoice, type Job,
  type JobId, type Setup, type SpeechProvider, type Voice } from '../protocol.ts'
import { getJob, loadExampleReference, loadSetup, submitJob, WorkbenchError } from './api.ts'
import { FishSpeechControls, type FishPreview } from './FishSpeechControls.tsx'
import type { CopyKey } from './locales.ts'
import { VoiceCloneDialog } from './VoiceCloneDialog.tsx'
import { VoiceLibraryDialog } from './VoiceLibraryDialog.tsx'
import { useReferenceUrl } from './use-reference-url.ts'

const storageKey = 'dsh.digital-human.last-job'
const supportedFiles = /\.(png|jpe?g|mp4|mov)$/i
const stageCopy = {
  queued: 'queued', avatar: 'avatar', voice: 'voiceStage', lipsync: 'lipsync',
  mux: 'mux', complete: 'complete', failed: 'renderFailed',
} satisfies Record<Job['stage'], CopyKey>

interface WorkbenchProps extends PropsLocale<'digital-human'> {
  readonly onCredentialChange: (listener: () => void) => () => void
}

function restoreJob(): JobId | null {
  try {
    const value = window.sessionStorage.getItem(storageKey)
    return isJobId(value) ? value : null
  } catch (_error) {
    // Storage can be disabled. The current workbench still tracks jobs in memory.
    return null
  }
}

function rememberJob(id: JobId | null): void {
  try {
    if (id) window.sessionStorage.setItem(storageKey, id)
    else window.sessionStorage.removeItem(storageKey)
  } catch (_error) {
    // Storage can be disabled. The current workbench still tracks jobs in memory.
  }
}

function voiceKey(voice: Voice): string {
  return voice.kind + ':' + voice.id
}

function errorCode(error: unknown): CopyKey {
  return error instanceof WorkbenchError ? error.code : 'unavailable'
}

/**
 * Render the sidebar's shared user glyph.
 * @param props - Requested icon dimensions.
 * @returns The digital-human navigation glyph.
 */
export function DigitalHumanIcon({ size }: PropsRuntime<'sidebar.panellist'>): ReactNode {
  return <IconUserOutlineRegular size={size} />
}

/**
 * Render the local full-frame workbench.
 * @param props - Plugin-localized copy.
 * @returns Workbench panel.
 */
export function Workbench({ t, onCredentialChange }: WorkbenchProps): ReactNode {
  const heading = useId()
  const source = useRef<HTMLInputElement>(null)
  const submission = useRef<AbortController | null>(null)
  const [setup, setSetup] = useState<Setup | null>(null)
  const [setupError, setSetupError] = useState<CopyKey | null>(null)
  const [setupAttempt, retrySetup] = useState(0)
  const [selectedFile, setFile] = useState<File | null>(null)
  const [exampleFile, setExampleFile] = useState<File | null>(null)
  const [exampleError, setExampleError] = useState<CopyKey | null>(null)
  const example = setup?.example
  const exampleName = example?.referenceName
  const file = selectedFile ?? (exampleFile?.name === exampleName ? exampleFile : null)
  const preview = useReferenceUrl(file)
  const [scriptInput, setScript] = useState<string>()
  const script = scriptInput ?? example?.script ?? ''
  const [voice, setVoice] = useState('')
  const [provider, setProvider] = useState<SpeechProvider>('qwen')
  const [fishVoice, setFishVoice] = useState('')
  const [fishVoicesRevision, refreshFishVoices] = useState(0)
  const [fishPreview, setFishPreview] = useState<FishPreview | null>(null)
  const [voiceDialog, setVoiceDialog] = useState<'create' | 'manage' | null>(null)
  const [expression, setExpression] = useState<Expression>('natural')
  const [formError, setFormError] = useState<CopyKey | null>(null)
  const [jobId, setJobId] = useState(restoreJob)
  const [job, setJob] = useState<Job | null>(null)
  const [jobError, setJobError] = useState<CopyKey | null>(null)
  const [pollAttempt, retryPoll] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [failedVideo, setFailedVideo] = useState<string>()
  const [videoSize, setVideoSize] = useState<{ source: string; ratio: number }>()

  useEffect(() => onCredentialChange(() => {
    retrySetup(attempt => attempt + 1)
    refreshFishVoices(revision => revision + 1)
  }), [onCredentialChange])

  useEffect(() => {
    const controller = new AbortController()
    void loadSetup(controller.signal).then(next => {
      if (controller.signal.aborted) return
      setSetup(next)
      setSetupError(null)
      setVoice(existing => {
        if (next.voices.some(entry => voiceKey(entry) === existing)) return existing
        const preferred = next.voices.find(entry => entry.kind === 'builtin' && entry.id === next.example?.voiceId)
        const fallback = preferred ?? next.voices[0]
        return fallback ? voiceKey(fallback) : ''
      })
      if (!next.expressive) setExpression('natural')
      if (!next.fish) setFishPreview(null)
    }, (error: unknown) => {
      if (!controller.signal.aborted) setSetupError(errorCode(error))
    })
    return () => controller.abort()
  }, [setupAttempt])

  useEffect(() => {
    if (!exampleName) return
    const controller = new AbortController()
    void loadExampleReference(exampleName, controller.signal).then(file => {
      if (!controller.signal.aborted) {
        setExampleFile(file)
        setExampleError(null)
      }
    }, (error: unknown) => {
      if (!controller.signal.aborted) setExampleError(errorCode(error))
    })
    return () => controller.abort()
  }, [exampleName])

  useEffect(() => () => submission.current?.abort(), [])

  useEffect(() => {
    if (!jobId) return
    const controller = new AbortController()
    let timer: number | undefined
    async function poll(id: JobId): Promise<void> {
      try {
        const current = await getJob(id, controller.signal)
        if (controller.signal.aborted) return
        setJob(current)
        if (current.status === 'queued' || current.status === 'running') {
          timer = window.setTimeout(() => { void poll(id) }, 1000)
        }
      } catch (error) {
        if (controller.signal.aborted) return
        const code = errorCode(error)
        setJobError(code)
        if (code === 'missingJob') {
          rememberJob(null)
          setJobId(null)
          setJob(null)
        }
      }
    }
    void poll(jobId)
    return () => {
      controller.abort()
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [jobId, pollAttempt])

  const selectedVoice = setup?.voices.find(entry => voiceKey(entry) === voice)
  const rendererReady = setup?.direct === true && setupError === null
  const ready = rendererReady && (provider === 'fish' || selectedVoice !== undefined)
  const speech = provider === 'fish'
    ? setup?.fish && fishPreview?.text === script.trim() ? fishPreview.id : undefined
    : selectedVoice
  const loading = setup === null && setupError === null
  const active = submitting || (jobId !== null && (job === null || job.status === 'queued' || job.status === 'running'))
  const videoResult = job?.status === 'complete' && jobId ? { id: jobId, filename: job.filename }
    : !active && !jobId && example ? { id: example.jobId, filename: 'digital-human-example.mp4' } : undefined
  const video = videoResult && videoPath + '?id=' + videoResult.id
  const previewError = video !== undefined && failedVideo === video
  const visibleFormError = formError ?? (!selectedFile && exampleName ? exampleError : null)
  const videoStyle: CSSProperties & { '--dsh-avatar-video-ratio': number } = {
    '--dsh-avatar-video-ratio': videoSize && videoSize.source === video ? videoSize.ratio : 16 / 9,
  }
  const readiness = setupError ?? (loading ? 'loading' : !rendererReady ? 'notReady' : !ready ? 'noVoices' : 'ready')

  function chooseFishVoice(id: string): void {
    setFishVoice(id)
    setFishPreview(null)
    setFormError(null)
  }

  function refreshVoices(removed?: CloneVoice | FishVoice): void {
    if (provider === 'fish') {
      if (removed && (removed.id === fishVoice.trim() || 'local:' + removed.id === fishVoice.trim())) chooseFishVoice('')
      refreshFishVoices(revision => revision + 1)
    } else {
      retrySetup(value => value + 1)
    }
  }

  function selectClonedVoice(created: CloneVoice | FishVoice): void {
    setVoiceDialog(null)
    if (provider === 'fish') {
      chooseFishVoice(created.kind === 'fishClone' ? created.id : 'local:' + created.id)
      if (created.kind === 'clone') {
        setSetup(previous => previous && {
          ...previous, voices: [created, ...previous.voices.filter(entry => voiceKey(entry) !== voiceKey(created))],
        })
      }
      refreshFishVoices(revision => revision + 1)
      return
    }
    if (created.kind !== 'clone') return
    setSetup(previous => previous && { ...previous, voices: [created, ...previous.voices.filter(item => voiceKey(item) !== voiceKey(created))] })
    setVoice(voiceKey(created))
    setProvider('qwen')
    setFishPreview(null)
    if (!setup || setupError) retrySetup(value => value + 1)
  }

  function chooseFile(next: File | undefined): void {
    setFormError(null)
    if (!next) return
    if (!supportedFiles.test(next.name) || next.size === 0) { setFormError('invalidMedia'); return }
    if (setup && next.size > setup.maxUploadBytes) { setFormError('uploadTooLarge'); return }
    setFile(next)
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (active || submission.current || !ready || !file || !script.trim() || !speech) return
    if (file.size > setup.maxUploadBytes) { setFormError('uploadTooLarge'); return }
    const controller = new AbortController()
    submission.current = controller
    setSubmitting(true)
    setFormError(null)
    try {
      const id = await submitJob(script.trim(), speech, expression, file, controller.signal)
      if (controller.signal.aborted) return
      rememberJob(id)
      setJob(null)
      setJobError(null)
      setFailedVideo(undefined)
      setJobId(id)
    } catch (error) {
      if (!controller.signal.aborted) {
        const code = errorCode(error)
        setFormError(code)
        if (code === 'fishPreviewMissing' || code === 'fishPreviewStale') setFishPreview(null)
      }
    } finally {
      submission.current = null
      if (!controller.signal.aborted) setSubmitting(false)
    }
  }

  if (setup?.initializeCommand) {
    return <div className="dsh-avatar-panel"><div className="dsh-avatar-layout">
      <header className="dsh-avatar-heading"><h1>{t('title')}</h1></header>
      <section className="dsh-avatar-card dsh-avatar-initialize" aria-labelledby={heading}>
        <h2 id={heading}>{t('initializeTitle')}</h2>
        <p>{t('initializeHint')}</p>
        <label className="dsh-avatar-field">
          <span className="dsh-avatar-label">{t('initializeCommand')}</span>
          <textarea readOnly value={setup.initializeCommand} rows={3} spellCheck={false}
            onFocus={event => event.currentTarget.select()} />
        </label>
        <p>{t('initializeFinish')}</p>
      </section>
    </div></div>
  }
  return (
    <div className="dsh-avatar-panel">
      <div className="dsh-avatar-layout">
        <header className="dsh-avatar-heading">
          <h1>{t('title')}</h1>
          <div className="dsh-avatar-readiness">
            <span role="status" data-ready={ready}>{t(readiness)}</span>
            {!ready && !loading && <Button size="sm" variant="outline" onClick={() => {
              setSetup(null)
              setSetupError(null)
              retrySetup(value => value + 1)
            }}>{t('retry')}</Button>}
            <Button variant="outline" aria-haspopup="dialog" disabled={provider === 'fish' && !setup?.fish}
              onClick={() => { setVoiceDialog('manage') }}>{t(provider === 'fish' ? 'fishManageVoices' : 'manageVoices')}</Button>
            <Button variant="outline" icon={<IconPlusOutlineRegular size={16} />} aria-haspopup="dialog"
              disabled={provider === 'fish' && !setup?.fish} onClick={() => { setVoiceDialog('create') }}>
              {t(provider === 'fish' ? 'fishCloneVoice' : 'cloneVoice')}
            </Button>
          </div>
        </header>

        <div className="dsh-avatar-grid">
          <form className="dsh-avatar-card dsh-avatar-form" onSubmit={event => { void submit(event) }}>
            <div className="dsh-avatar-field">
              <span className="dsh-avatar-label">{t('source')}</span>
              <div className="dsh-avatar-source">
                {preview && file
                  ? /\.(png|jpe?g)$/i.test(file.name)
                    ? <img src={preview} alt={file.name} />
                    : <video src={preview} muted playsInline preload="metadata" aria-label={file.name} />
                  : <IconUserOutlineRegular size={24} />}
                <div><p>{file?.name ?? t('sourceEmpty')}</p><small>{t('sourceHint')}</small></div>
                <input ref={source} type="file" hidden accept=".png,.jpg,.jpeg,.mp4,.mov"
                  aria-label={t('source')} onChange={event => {
                    chooseFile(event.currentTarget.files?.[0])
                    event.currentTarget.value = ''
                  }} />
                <Button variant="outline" size="sm" disabled={active} onClick={() => source.current?.click()}>
                  {t('choose')}
                </Button>
              </div>
            </div>

            <label className="dsh-avatar-field">
              <span className="dsh-avatar-label">{t('script')} <small>{script.length} / {maxScriptLength}</small></span>
              <textarea value={script} maxLength={maxScriptLength} placeholder={t('placeholder')}
                onChange={event => setScript(event.currentTarget.value)} disabled={active} />
            </label>

            <div className="dsh-avatar-options">
              <label className="dsh-avatar-field">
                <span className="dsh-avatar-label">{t('voiceProvider')}</span>
                <select value={provider} disabled={active || !rendererReady} onChange={(event) => {
                  setProvider(event.currentTarget.value === 'fish' ? 'fish' : 'qwen')
                  setFishPreview(null)
                  setFormError(null)
                }}>
                  <option value="qwen">{t('qwenProvider')}</option>
                  <option value="fish">{t('fishProvider')}</option>
                </select>
              </label>
              <label className="dsh-avatar-field">
                <span className="dsh-avatar-label">{t('expression')}</span>
                <select value={expression} disabled={active || !rendererReady}
                  onChange={(event) => { setExpression(event.currentTarget.value === 'expressive' ? 'expressive' : 'natural') }}>
                  <option value="natural">{t('natural')}</option>
                  <option value="expressive" disabled={!setup?.expressive}>{t('expressive')}</option>
                </select>
              </label>
            </div>
            {provider === 'qwen' ? (
              <label className="dsh-avatar-field">
                <span className="dsh-avatar-label">{t('voice')}</span>
                <select value={voice} disabled={active || !ready} onChange={event => setVoice(event.currentTarget.value)}>
                  {(['builtin', 'clone'] as const).map(kind => {
                    const voices = setup?.voices.filter(entry => entry.kind === kind) ?? []
                    return voices.length > 0 && <optgroup key={kind} label={t(kind)}>
                      {voices.map(entry => <option key={voiceKey(entry)} value={voiceKey(entry)}>{entry.label}</option>)}
                    </optgroup>
                  })}
                </select>
              </label>
            ) : setup?.fish ? <FishSpeechControls t={t} script={script.trim()} preview={fishPreview}
              referenceId={fishVoice} voicesRevision={fishVoicesRevision} onVoice={chooseFishVoice}
              disabled={active || !rendererReady} onPreview={(next) => {
                setFishPreview(next)
                setFormError(null)
              }} /> : <p className="dsh-avatar-error" role="status">{t('fishNotConfigured')}</p>}
            {visibleFormError && <p className="dsh-avatar-error" role="alert">{t(visibleFormError)}</p>}
            <div className="dsh-avatar-actions">
              <Button type="submit" variant="primary" disabled={active || !ready || !file || !script.trim() || !speech}>
                {t(submitting ? 'starting' : provider === 'fish' ? 'generateWithFishPreview' : 'generate')}
              </Button>
            </div>
          </form>

          <section className="dsh-avatar-card dsh-avatar-result" aria-labelledby={heading}>
            <h2 id={heading}>{t('output')}</h2>
            <div className="dsh-avatar-screen">
              {video && !previewError
                ? <video key={video} src={video} controls playsInline preload="metadata" aria-label={t('output')}
                  style={videoStyle} onLoadedMetadata={event => {
                    const element = event.currentTarget
                    if (!element.videoWidth || !element.videoHeight) { setFailedVideo(video); return }
                    setVideoSize({ source: video, ratio: element.videoWidth / element.videoHeight })
                  }}
                  onError={() => setFailedVideo(video)} />
                : <div>
                  <IconPlayOutlineRegular size={24} />
                  <p>{t(previewError ? 'previewFailed' : active ? stageCopy[job?.stage ?? 'queued'] : 'outputEmpty')}</p>
                </div>}
            </div>
            {active && !jobError && <progress aria-label={t(stageCopy[job?.stage ?? 'queued'])} max={100}
              value={job?.status === 'running' ? job.progress : undefined} />}
            {job?.status === 'failed' && <p className="dsh-avatar-error" role="alert">{t('renderFailed')}</p>}
            {jobError && <div className="dsh-avatar-readiness">
              <p className="dsh-avatar-error" role="alert">{t(jobError)}</p>
              {jobId && <Button size="sm" variant="outline" onClick={() => {
                setJobError(null)
                retryPoll(value => value + 1)
              }}>{t('retry')}</Button>}
            </div>}
            {video && videoResult && <div className="dsh-avatar-actions">
              <a className="dsh-avatar-download" href={video} download={videoResult.filename}>
                <IconDownloadOutlineRegular size={16} />{t('download')}
              </a>
            </div>}
          </section>
        </div>
        {voiceDialog === 'create' && <VoiceCloneDialog t={t} provider={provider} onCreated={selectClonedVoice} onClose={refresh => {
          setVoiceDialog(null)
          if (refresh) refreshVoices()
        }} />}
        {voiceDialog === 'manage' && <VoiceLibraryDialog t={t} provider={provider} onClose={() => setVoiceDialog(null)}
          onChanged={refreshVoices} />}
      </div>
    </div>
  )
}
