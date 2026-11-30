/** Edit and audition Fish Audio settings and save them as reusable presets. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { fishAudioPath, fishModels, isFishVoiceSelection, type CloneVoice, type FishPreset, type FishPreviewId,
  type FishSettings, type FishVoice } from '../protocol.ts'
import { listClonedVoices, listFishPresets, listFishVoices, previewFish, saveFishPreset, WorkbenchError } from './api.ts'
import type { CopyKey } from './locales.ts'

type Draft = Omit<FishSettings, 'referenceId' | 'speed' | 'temperature' | 'topP'> & {
  readonly speed: string
  readonly temperature: string
  readonly topP: string
}

/** Identifies the prepared narration and the script read in the preview. */
export interface FishPreview {
  readonly id: FishPreviewId
  readonly text: string
}

interface Props extends PropsLocale<'digital-human'> {
  readonly script: string
  readonly disabled: boolean
  readonly referenceId: string
  readonly voicesRevision: number
  readonly preview: FishPreview | null
  readonly onPreview: (preview: FishPreview | null) => void
  readonly onVoice: (referenceId: string) => void
}

function asDraft(settings: FishSettings): Draft {
  return { model: settings.model, emotion: settings.emotion, speed: String(settings.speed),
    temperature: String(settings.temperature), topP: String(settings.topP) }
}

function settingsOf(draft: Draft, referenceId: string): FishSettings | null {
  const { model, emotion, speed, temperature, topP } = draft
  const cue = emotion.trim().replace(/^\[([^\[\]]+)\]$/, '$1').trim()
  if (!isFishVoiceSelection(referenceId.trim()) || !cue
    || /[\[\]\x00-\x1f]/.test(cue)
    || !speed || !temperature || !topP
    || !(Number(speed) >= 0.5 && Number(speed) <= 2)
    || !(Number(temperature) >= 0 && Number(temperature) <= 1)
    || !(Number(topP) >= 0 && Number(topP) <= 1)) return null
  return { model, referenceId: referenceId.trim(), emotion: cue, speed: Number(speed),
    temperature: Number(temperature), topP: Number(topP) }
}

function failure(error: unknown, fallback: CopyKey): CopyKey {
  return error instanceof WorkbenchError ? error.code : fallback
}

/**
 * Render controls for one Fish Audio draft and its matching audio preview.
 * @param props - The current script, preview and localized controls.
 * @returns The synthesis controls and local preset editor.
 */
export function FishSpeechControls({ t, script, disabled, referenceId, voicesRevision, preview, onPreview, onVoice }: Props): ReactNode {
  const emotionList = useId()
  const operation = useRef<AbortController | null>(null)
  const [draft, setDraft] = useState<Draft>({
    model: 's2.1-pro-free', emotion: 'calm', speed: '1', temperature: '0.7', topP: '0.7',
  })
  const [voices, setVoices] = useState<readonly FishVoice[]>([])
  const [references, setReferences] = useState<readonly CloneVoice[]>([])
  const [referenceError, setReferenceError] = useState(false)
  const [voiceError, setVoiceError] = useState(false)
  const [voiceAttempt, retryVoices] = useState(0)
  const [presets, setPresets] = useState<readonly FishPreset[]>([])
  const [name, setName] = useState('')
  const [listError, setListError] = useState<CopyKey | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [error, setError] = useState<CopyKey | null>(null)
  const [notice, setNotice] = useState<CopyKey | null>(null)
  const [busy, setBusy] = useState<'preview' | 'save' | null>(null)
  const settings = settingsOf(draft, referenceId)
  const voice = voices.find(entry => entry.id === referenceId.trim())
  const waitingForVoice = voice !== undefined && voice.state !== 'trained'
  const matching = preview?.text === script ? preview : null
  const locked = disabled || busy !== null
  const exists = presets.some(preset => preset.name === name.trim())

  useEffect(() => {
    const controller = new AbortController()
    void listFishPresets(controller.signal).then((list) => {
      if (!controller.signal.aborted) {
        setPresets(list)
        setListError(null)
      }
    }, (cause: unknown) => {
      if (!controller.signal.aborted) setListError(failure(cause, 'fishPresetsUnavailable'))
    })
    return () => { controller.abort() }
  }, [refresh])

  useEffect(() => () => operation.current?.abort(), [])

  useEffect(() => {
    const controller = new AbortController()
    void listFishVoices(controller.signal).then((result) => {
      if (!controller.signal.aborted) {
        setVoices(result)
        setVoiceError(false)
      }
    }, () => {
      if (!controller.signal.aborted) setVoiceError(true)
    })
    return () => { controller.abort() }
  }, [voiceAttempt, voicesRevision])

  useEffect(() => {
    const controller = new AbortController()
    void listClonedVoices(controller.signal).then((result) => {
      if (!controller.signal.aborted) {
        setReferences(result)
        setReferenceError(false)
      }
    }, () => {
      if (!controller.signal.aborted) setReferenceError(true)
    })
    return () => { controller.abort() }
  }, [voiceAttempt, voicesRevision])

  function change(next: Draft): void {
    setDraft(next)
    onPreview(null)
    setError(null)
    setNotice(null)
  }

  async function run(kind: 'preview' | 'save'): Promise<void> {
    if (operation.current || locked || !settings || (kind === 'preview' && waitingForVoice)) return
    const controller = new AbortController()
    operation.current = controller
    setBusy(kind)
    setError(null)
    setNotice(null)
    try {
      if (kind === 'preview' && script) {
        onPreview(null)
        const id = await previewFish(script, settings, controller.signal)
        if (!controller.signal.aborted) onPreview({ id, text: script })
      }
      if (kind === 'save' && matching && name.trim()) {
        const updated = await saveFishPreset(name.trim(), matching.id, controller.signal)
        if (!controller.signal.aborted) {
          setPresets(updated)
          setNotice('fishPresetSaved')
        }
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        const code = failure(cause, kind === 'save' ? 'fishPresetSaveUnknown' : 'fishUnavailable')
        setError(code)
        if (code === 'fishPreviewMissing') onPreview(null)
      }
    } finally {
      operation.current = null
      if (!controller.signal.aborted) setBusy(null)
    }
  }

  return <div className="dsh-avatar-fish">
    <label className="dsh-avatar-field">
      <span className="dsh-avatar-label">{t('fishPresets')}</span>
      <select value="" disabled={locked || !presets.length} onChange={(event) => {
        const preset = presets.find(item => item.name === event.currentTarget.value)
        if (preset) {
          change(asDraft(preset.settings))
          onVoice(preset.settings.referenceId)
          setName(preset.name)
        }
      }}>
        <option value="">{t(presets.length ? 'fishChoosePreset' : 'fishNoPresets')}</option>
        {presets.map(preset => <option key={preset.name} value={preset.name}>{preset.name}</option>)}
      </select>
    </label>
    {listError && <div className="dsh-avatar-voice-actions">
      <p className="dsh-avatar-error" role="alert">{t(listError)}</p>
      <Button type="button" size="sm" variant="outline" onClick={() => { setRefresh(count => count + 1) }}>{t('retry')}</Button>
    </div>}
    <label className="dsh-avatar-field">
      <span className="dsh-avatar-label">{t('fishVoiceSelection')}</span>
      <select value={voice?.id ?? (references.some(entry => 'local:' + entry.id === referenceId) ? referenceId : '')}
        disabled={locked} onChange={(event) => {
          onVoice(event.currentTarget.value)
          setError(null)
          setNotice(null)
        }}>
        <option value="">{t('fishChooseOwnedVoice')}</option>
        {references.length > 0 && <optgroup label={t('fishLocalReferences')}>
          {references.map(entry => <option key={entry.id} value={'local:' + entry.id}>{entry.label}</option>)}
        </optgroup>}
        {voices.length > 0 && <optgroup label={t('fishOwnedVoices')}>
          {voices.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </optgroup>}
      </select>
    </label>
    {!referenceId && <small>{t('fishMissingReferenceHint')}</small>}
    {referenceId.startsWith('local:') && <small>{t('fishLocalReferenceUseHint')}</small>}
    {referenceError && <div className="dsh-avatar-voice-actions">
      <p className="dsh-avatar-error" role="alert">{t('voiceLibraryFailed')}</p>
      <Button type="button" variant="outline" size="sm" onClick={() => { retryVoices(count => count + 1) }}>{t('retry')}</Button>
    </div>}
    {(voiceError || waitingForVoice) && <div className="dsh-avatar-voice-actions">
      <p role={voiceError ? 'alert' : 'status'} className={voiceError ? 'dsh-avatar-error' : 'dsh-avatar-voice-question'}>
        {t(voiceError ? 'fishVoiceLibraryFailed' : voice?.state === 'failed' ? 'fishVoiceFailed' : 'fishVoiceProcessing')}
      </p>
      <Button type="button" variant="outline" size="sm" disabled={locked}
        onClick={() => { retryVoices(count => count + 1) }}>{t('refreshVoiceLibrary')}</Button>
    </div>}
    <div className="dsh-avatar-fish-fields">
      {!referenceId.startsWith('local:') && <label className="dsh-avatar-field">
        <span className="dsh-avatar-label">{t('fishReferenceId')}</span>
        <input value={referenceId} disabled={locked} maxLength={128} spellCheck={false}
          onChange={(event) => {
            onVoice(event.currentTarget.value)
            setError(null)
            setNotice(null)
          }} />
      </label>}
      <label className="dsh-avatar-field">
        <span className="dsh-avatar-label">{t('fishEmotion')}</span>
        <input list={emotionList} value={draft.emotion} disabled={locked} maxLength={80}
          onChange={(event) => { change({ ...draft, emotion: event.currentTarget.value }) }} />
        <datalist id={emotionList}>
          <option value="calm" label={t('fishCalm')} />
          <option value="confident" label={t('fishConfident')} />
          <option value="excited" label={t('fishExcited')} />
        </datalist>
      </label>
    </div>
    <details>
      <summary>{t('fishAdvanced')}</summary>
      <div className="dsh-avatar-fish-fields">
        <label className="dsh-avatar-field">
          <span className="dsh-avatar-label">{t('fishModel')}</span>
          <select value={draft.model} disabled={locked} onChange={(event) => {
            const model = fishModels.find(value => value === event.currentTarget.value)
            if (model) change({ ...draft, model })
          }}>
            {fishModels.map(model => <option key={model} value={model}>
              {t(model === 's2.1-pro-free' ? 'fishFreeModel' : 'fishPaidModel', { model })}
            </option>)}
          </select>
        </label>
        <label className="dsh-avatar-field">
          <span className="dsh-avatar-label">{t('fishSpeed')}</span>
          <input type="number" min="0.5" max="2" step="any" value={draft.speed} disabled={locked}
            onChange={(event) => { change({ ...draft, speed: event.currentTarget.value }) }} />
        </label>
        <label className="dsh-avatar-field">
          <span className="dsh-avatar-label">{t('fishTemperature')}</span>
          <input type="number" min="0" max="1" step="any" value={draft.temperature} disabled={locked}
            onChange={(event) => { change({ ...draft, temperature: event.currentTarget.value }) }} />
        </label>
        <label className="dsh-avatar-field">
          <span className="dsh-avatar-label">{t('fishTopP')}</span>
          <input type="number" min="0" max="1" step="any" value={draft.topP} disabled={locked}
            onChange={(event) => { change({ ...draft, topP: event.currentTarget.value }) }} />
        </label>
      </div>
    </details>
    <div className="dsh-avatar-voice-actions">
      <Button type="button" variant="outline" disabled={locked || !script || !settings || waitingForVoice}
        onClick={() => { void run('preview') }}>{t(busy === 'preview' ? 'fishPreviewing' : 'fishPreview')}</Button>
    </div>
    {matching && <div className="dsh-avatar-voice-preview">
      <audio key={matching.id} controls preload="metadata" src={fishAudioPath + '?id=' + matching.id}
        aria-label={t('fishListen')} onError={() => {
          setError('fishPreviewMissing')
          onPreview(null)
        }} />
      <div className="dsh-avatar-fish-fields dsh-avatar-fish-save">
        <label className="dsh-avatar-field">
          <span className="dsh-avatar-label">{t('fishPresetName')}</span>
          <input value={name} maxLength={80} disabled={locked}
            onChange={(event) => {
              setName(event.currentTarget.value)
              setNotice(null)
            }} />
        </label>
        <Button type="button" variant="outline" disabled={locked || !name.trim()} onClick={() => { void run('save') }}>
          {t(busy === 'save' ? 'changeVoicePending' : exists ? 'fishUpdatePreset' : 'fishSavePreset')}
        </Button>
      </div>
    </div>}
    {error && <div className="dsh-avatar-voice-actions">
      <p className="dsh-avatar-error" role="alert">{t(error)}</p>
      {error === 'fishPresetSaveUnknown' && <Button type="button" size="sm" variant="outline" onClick={() => {
        setError(null)
        setRefresh(count => count + 1)
      }}>{t('refreshVoiceLibrary')}</Button>}
    </div>}
    {notice && <span role="status">{t(notice)}</span>}
  </div>
}
