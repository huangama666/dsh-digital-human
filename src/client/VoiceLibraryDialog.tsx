/** Management dialog for the selected provider's clone library. */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { maxVoiceNameLength, type CloneVoice, type FishVoice, type SpeechProvider, type VoiceEdit } from '../protocol.ts'
import { editClonedVoice, listClonedVoices, listFishVoices, WorkbenchError } from './api.ts'
import type { CopyKey } from './locales.ts'

type Props = PropsLocale<'digital-human'> & {
  provider: SpeechProvider
  onClose: () => void
  onChanged: (removed?: CloneVoice | FishVoice) => void
}
type Selection = { kind: VoiceEdit['kind']; voice: CloneVoice | FishVoice }

/**
 * List saved clones and persist edits to their names or reference recordings.
 * @param props - Localized labels, dialog close and workbench refresh callbacks.
 * @returns The voice library dialog.
 */
export function VoiceLibraryDialog({ t, provider, onClose, onChanged }: Props): ReactNode {
  const formId = useId()
  const submission = useRef<AbortController | null>(null)
  const renameInput = useRef<HTMLInputElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const [voices, setVoices] = useState<readonly (CloneVoice | FishVoice)[] | null>(null)
  const [attempt, retry] = useState(0)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<CopyKey | null>(null)
  const [storage, setStorage] = useState<'local' | 'cloud'>('local')
  const libraryProvider = provider === 'fish' && storage === 'cloud' ? 'fish' : 'qwen'
  const needsRefresh = error === 'voiceChangeUnknown' || error === 'voiceMissing'

  useEffect(() => {
    const controller = new AbortController()
    const load = libraryProvider === 'fish' ? listFishVoices : listClonedVoices
    void load(controller.signal).then(entries => {
      if (!controller.signal.aborted) setVoices(entries)
    }, (failure: unknown) => {
      if (!controller.signal.aborted) {
        setError(failure instanceof WorkbenchError && failure.code !== 'unavailable'
          ? failure.code : libraryProvider === 'fish' ? 'fishVoiceLibraryFailed' : 'voiceLibraryFailed')
      }
    })
    return () => controller.abort()
  }, [attempt, libraryProvider])

  useEffect(() => () => submission.current?.abort(), [])

  useEffect(() => {
    if (selection?.kind === 'rename') {
      renameInput.current?.focus()
      renameInput.current?.select()
    } else {
      cancel.current?.focus()
    }
  }, [selection])

  function refresh(): void {
    setSelection(null)
    setError(null)
    setVoices(null)
    retry(value => value + 1)
    onChanged()
  }

  function close(): void {
    if (submission.current) return
    if (!selection) {
      onClose()
    } else if (needsRefresh) {
      refresh()
    } else {
      setSelection(null)
      setError(null)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!selection || submission.current || needsRefresh) return
    const { kind, voice } = selection
    const label = renameInput.current?.value.trim() ?? ''
    if (kind === 'rename' && (!label || label.length > maxVoiceNameLength)) {
      setError('invalidVoiceName')
      return
    }

    const controller = new AbortController()
    submission.current = controller
    setPending(true)
    setError(null)
    try {
      await editClonedVoice(kind === 'rename' ? { kind, id: voice.id, label } : { kind, id: voice.id }, libraryProvider, controller.signal)
      if (!controller.signal.aborted) {
        setVoices(entries => entries?.flatMap(entry => {
          if (entry.id !== voice.id) return [entry]
          return kind === 'rename' ? [{ ...entry, label }] : []
        }) ?? null)
        setSelection(null)
        onChanged(kind === 'delete' ? voice : undefined)
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof WorkbenchError ? failure.code : 'voiceChangeUnknown')
    } finally {
      submission.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  const deleting = selection?.kind === 'delete'
  const titleKey = selection ? deleting ? 'deleteClone' : 'renameClone' : provider === 'fish' ? 'fishManageVoices' : 'manageVoices'
  return (
    <Modal open title={t(titleKey)} closeLabel={t('closeVoiceLibrary')} onClose={close}
      {...deleting && { tone: 'warning' as const }} footer={
        <>
          <Button ref={cancel} disabled={pending} onClick={close}>{t(selection ? 'cancelVoice' : 'closeLibrary')}</Button>
          {needsRefresh || (!selection && error)
            ? <Button variant="outline" onClick={refresh}>{t('refreshVoiceLibrary')}</Button>
            : selection && <Button type="submit" form={formId} variant={deleting ? 'outline' : 'primary'} disabled={pending}>
              {t(deleting ? pending ? 'deleteVoicePending' : 'confirmDeleteVoice' : pending ? 'changeVoicePending' : 'saveVoiceName')}
            </Button>}
        </>
      }>
      <div className="dsh-avatar-voice-form">
        {provider === 'fish' && !selection && <label className="dsh-avatar-field">
          <span className="dsh-avatar-label">{t('fishVoiceStorage')}</span>
          <select value={storage} disabled={pending} onChange={(event) => {
            setStorage(event.currentTarget.value === 'cloud' ? 'cloud' : 'local')
            setVoices(null)
            setError(null)
          }}>
            <option value="local">{t('fishLocalStorage')}</option>
            <option value="cloud">{t('fishOwnedVoices')}</option>
          </select>
        </label>}
        {selection && <form id={formId} onSubmit={event => { void submit(event) }}>
            {deleting
              ? <p className="dsh-avatar-voice-question">
                  {t(libraryProvider === 'fish' ? 'fishDeleteCloneHint' : 'deleteCloneHint', { name: selection.voice.label })}
                </p>
              : <label className="dsh-avatar-field">
                <span className="dsh-avatar-label">{t('voiceName')}</span>
                <input ref={renameInput} required maxLength={maxVoiceNameLength} defaultValue={selection.voice.label}
                  disabled={pending || needsRefresh} />
              </label>}
          </form>}
        {!selection && !error && (voices?.length
          ? <ul className="dsh-avatar-voice-library" aria-label={t('clone')}>
            {voices.map(voice => (
              <li key={voice.id} aria-label={voice.label}>
                <span>{voice.label}</span>
                {voice.kind === 'fishClone' && voice.state !== 'trained' &&
                  <small>{t(voice.state === 'failed' ? 'fishVoiceFailed' : 'fishVoiceProcessing')}</small>}
                <div className="dsh-avatar-voice-actions">
                  <Button variant="outline" size="sm" onClick={() => setSelection({ kind: 'rename', voice })}>{t('renameVoice')}</Button>
                  <Button size="sm" onClick={() => setSelection({ kind: 'delete', voice })}>{t('deleteVoice')}</Button>
                </div>
              </li>
            ))}
          </ul>
          : <p role="status" className="dsh-avatar-voice-question">{t(voices ? 'emptyCloneLibrary' : 'voiceLibraryLoading')}</p>)}
        {error && <p className="dsh-avatar-error" role="alert">{t(error)}</p>}
      </div>
    </Modal>
  )
}
