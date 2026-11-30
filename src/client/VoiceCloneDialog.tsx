/** Reference audio and transcript form for Qwen and Fish Audio voice cloning. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import {
  isVoiceAudioName, maxVoiceAudioBytes, maxVoiceNameLength, maxVoiceTranscriptLength, voiceAudioExtensions,
  type CloneVoice, type FishVoice, type SpeechProvider,
} from '../protocol.ts'
import { createClonedVoice, WorkbenchError } from './api.ts'
import type { CopyKey } from './locales.ts'
import { recordVoice, VoiceRecordingError } from './record-voice.ts'
import { useReferenceUrl } from './use-reference-url.ts'

type Props = PropsLocale<'digital-human'> & {
  provider: SpeechProvider
  onClose: (refresh: boolean) => void
  onCreated: (voice: CloneVoice | FishVoice) => void
}

type Capture = { controller: AbortController; stop?: () => void }
type CapturePhase = 'idle' | 'opening' | 'recording' | 'finishing'

/**
 * Store a cloned voice with the selected provider and return it to the workbench.
 * @param props - Localized labels, close action and successful selection callback.
 * @returns The recording and upload dialog.
 */
export function VoiceCloneDialog({ t, provider, onClose, onCreated }: Props): ReactNode {
  const formId = useId()
  const recordingHint = useId()
  const transcriptHint = useId()
  const chooser = useRef<HTMLInputElement>(null)
  const cloneForm = useRef<HTMLFormElement>(null)
  const submission = useRef<AbortController | null>(null)
  const capture = useRef<Capture | null>(null)
  const [pending, setPending] = useState(false)
  const [phase, setPhase] = useState<CapturePhase>('idle')
  const [reference, setReference] = useState<{ file: File; source: 'microphone' | 'file' } | null>(null)
  const [error, setError] = useState<CopyKey | null>(null)
  const [storage, setStorage] = useState<'local' | 'cloud'>('local')
  const preview = useReferenceUrl(reference?.file ?? null)
  const capturing = phase !== 'idle'
  const saveUncertain = error === 'voiceSaveUnknown'

  useEffect(() => () => {
    submission.current?.abort()
    capture.current?.controller.abort()
  }, [])

  function close(): void {
    if (submission.current) return
    capture.current?.controller.abort()
    onClose(saveUncertain)
  }

  function selectAudio(file: File, selectedSource: 'microphone' | 'file'): void {
    if (!file.size || !isVoiceAudioName(file.name)) {
      setError('invalidVoiceAudio')
      return
    }
    if (file.size > maxVoiceAudioBytes) {
      setError('voiceAudioTooLarge')
      return
    }
    setReference({ file, source: selectedSource })
    setError(null)
  }

  async function startRecording(): Promise<void> {
    if (capture.current || submission.current || saveUncertain) return
    const next: Capture = { controller: new AbortController() }
    capture.current = next
    setPhase('opening')
    setError(null)
    try {
      const recording = await recordVoice(next.controller.signal, stop => {
        next.stop = stop
        setPhase('recording')
      })
      if (!next.controller.signal.aborted) selectAudio(recording, 'microphone')
    } catch (failure) {
      if (!next.controller.signal.aborted) setError(failure instanceof VoiceRecordingError ? failure.code : 'recordingFailed')
    } finally {
      capture.current = null
      if (!next.controller.signal.aborted) setPhase('idle')
    }
  }

  function stopRecording(): void {
    if (!capture.current?.stop) return
    setPhase('finishing')
    capture.current.stop()
  }

  async function submit(element: HTMLFormElement, localReference = false): Promise<void> {
    if (capture.current || submission.current || saveUncertain) return
    const form = new FormData(element)
    const name = form.get('name')
    const transcript = form.get('reference_text')
    if (typeof name !== 'string' || !name.trim() || typeof transcript !== 'string' || !transcript.trim()) {
      setError('invalidVoiceFields')
      return
    }
    if (!reference) {
      setError('invalidVoiceAudio')
      return
    }
    form.set('audio', reference.file)
    const controller = new AbortController()
    submission.current = controller
    setPending(true)
    setError(null)
    try {
      const target = provider === 'fish' && (storage === 'local' || localReference) ? 'qwen' : provider
      const voice = await createClonedVoice(form, target, controller.signal)
      if (!controller.signal.aborted) onCreated(voice)
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof WorkbenchError ? failure.code : 'voiceSaveUnknown')
    } finally {
      submission.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return (
    <Modal open title={t(provider === 'fish' ? 'fishCloneVoice' : 'cloneVoice')} closeLabel={t('closeVoiceDialog')} onClose={close} footer={
      <>
        <Button disabled={pending} onClick={close}>{t('cancelVoice')}</Button>
        <Button type="submit" form={formId} variant="primary" disabled={capturing || pending || saveUncertain}>
          {t(pending ? 'savingVoice' : 'useClonedVoice')}
        </Button>
      </>
    }>
      <form ref={cloneForm} id={formId} className="dsh-avatar-voice-form" onSubmit={(event) => {
        event.preventDefault()
        void submit(event.currentTarget)
      }}>
        {provider === 'fish' && <>
          <label className="dsh-avatar-field">
            <span className="dsh-avatar-label">{t('fishVoiceStorage')}</span>
            <select value={storage} disabled={pending || capturing || saveUncertain} onChange={(event) => {
              setStorage(event.currentTarget.value === 'cloud' ? 'cloud' : 'local')
              setError(null)
            }}>
              <option value="local">{t('fishLocalStorage')}</option>
              <option value="cloud">{t('fishCloudStorage')}</option>
            </select>
          </label>
          <p className="dsh-avatar-voice-question">{t(storage === 'local' ? 'fishLocalReferenceHint' : 'fishCloneUploadHint')}</p>
        </>}
        <label className="dsh-avatar-field">
          <span className="dsh-avatar-label">{t('voiceName')}</span>
          <input name="name" required maxLength={maxVoiceNameLength} disabled={pending} data-modal-autofocus />
        </label>
        <fieldset className="dsh-avatar-voice-audio dsh-avatar-field" aria-describedby={recordingHint}>
          <legend className="dsh-avatar-label">{t('voiceRecording')}</legend>
          <div className="dsh-avatar-voice-actions">
            <Button variant="outline" disabled={pending || saveUncertain || (capturing && phase !== 'recording')}
              onClick={phase === 'recording' ? stopRecording : () => { void startRecording() }}>
              {t(phase === 'recording' ? 'stopVoiceRecording' : reference?.source === 'microphone' ? 'recordAgain' : 'startVoiceRecording')}
            </Button>
            <Button variant="outline" disabled={pending || capturing || saveUncertain} onClick={() => chooser.current?.click()}>
              {t('chooseVoiceFile')}
            </Button>
            <input ref={chooser} type="file" hidden aria-label={t('chooseVoiceFile')}
              accept={voiceAudioExtensions.map(extension => '.' + extension).join(',')} disabled={pending || capturing || saveUncertain}
              onChange={event => {
                const file = event.currentTarget.files?.[0]
                if (file && !capture.current && !submission.current && !saveUncertain) selectAudio(file, 'file')
                event.currentTarget.value = ''
              }} />
          </div>
          <small id={recordingHint}>{t('voiceRecordingHint')}</small>
          {capturing && <p role="status" className="dsh-avatar-voice-capture">
            {t(phase === 'opening' ? 'openingMicrophone' : phase === 'recording' ? 'voiceRecordingActive' : 'finishingVoiceRecording')}
          </p>}
          {!capturing && preview && <div className="dsh-avatar-voice-preview">
            {reference?.source === 'file' && <span>{reference.file.name}</span>}
            <audio key={preview} src={preview} controls preload="metadata" aria-label={t('referenceAudioPreview')} />
          </div>}
        </fieldset>
        <div className="dsh-avatar-field">
          <label className="dsh-avatar-label" htmlFor={formId + '-transcript'}>{t('voiceTranscript')}</label>
          <textarea id={formId + '-transcript'} name="reference_text" required maxLength={maxVoiceTranscriptLength}
            aria-describedby={transcriptHint} disabled={pending} />
          <small id={transcriptHint}>{t('voiceTranscriptHint')}</small>
        </div>
        {error && <p className="dsh-avatar-error" role="alert">{t(error)}</p>}
        {provider === 'fish' && error === 'fishClonePermission' &&
          <Button type="button" variant="outline" disabled={pending} onClick={() => {
            if (cloneForm.current) void submit(cloneForm.current, true)
          }}>
            {t('fishSaveLocalReference')}
          </Button>}
      </form>
    </Modal>
  )
}
