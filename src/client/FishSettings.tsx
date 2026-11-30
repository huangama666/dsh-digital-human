/** Manage the Fish Audio credential from the Harness Settings dialog. */
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Button, SettingsSecretField } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'

interface CredentialStatus {
  readonly configured: boolean
  readonly source?: string
  readonly writable: boolean
}

/** Settings actions backed by the native credentials Remote. */
export interface FishCredentialActions {
  /** Read UI-safe credentials metadata. */
  read: () => Promise<CredentialStatus>
  /** Store a replacement value or remove the saved value. */
  write: (key: string | null) => Promise<void>
}

interface Props extends PropsLocale<'digital-human'> {
  readonly credentials: FishCredentialActions
}

/**
 * Render the host-owned secret's presence and write controls.
 * @param props - Localized copy and credential operations.
 * @returns The Fish Audio Settings section.
 */
export function FishSettings({ t, credentials }: Props): ReactNode {
  const id = useId()
  const [status, setStatus] = useState<CredentialStatus>()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'fishKeyReadError' | 'fishKeyWriteError'>()
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState<'fishKeySaved' | 'fishKeyRemoved'>()

  useEffect(() => {
    let current = true
    void credentials.read().then((value) => {
      if (!current) return
      setStatus(value)
      setError(undefined)
    }, () => {
      if (current) setError('fishKeyReadError')
    })
    return () => { current = false }
  }, [attempt, credentials])

  async function update(value: string | null): Promise<void> {
    setBusy(true)
    setError(undefined)
    setNotice(undefined)
    try {
      await credentials.write(value)
    } catch (_error) {
      setError('fishKeyWriteError')
      return
    } finally {
      setBusy(false)
    }
    setKey('')
    setStatus(undefined)
    setAttempt(count => count + 1)
    setNotice(value === null ? 'fishKeyRemoved' : 'fishKeySaved')
  }

  const valid = /^[!-~]{1,4096}$/.test(key.trim())
  const disabled = busy || status?.writable !== true
  const stateLabel = status?.configured === true ? t(status.source === 'file' ? 'fishKeyStored' : 'fishKeyExternal')
    : status === undefined ? t(error === 'fishKeyReadError' ? 'fishKeyUnknown' : 'fishKeyLoading') : t('fishKeyUnset')

  return <form className="dsh-avatar-fish-settings" onSubmit={(event) => {
    event.preventDefault()
    if (!disabled && valid) void update(key.trim())
  }}>
    <SettingsSecretField id={id} label={t('fishKeyLabel')} hint={t('fishKeyHint')}
      configured={status?.configured === true} stateLabel={stateLabel} text={key} disabled={disabled}
      onEdit={(value) => { setKey(value) }} />
    <div className="dsh-avatar-voice-actions">
      <Button type="submit" variant="primary" disabled={disabled || !valid}>{t('fishKeySave')}</Button>
      {status?.source === 'file' && <Button type="button" variant="outline" disabled={disabled}
        onClick={() => { void update(null) }}>{t('fishKeyRemove')}</Button>}
    </div>
    {error && <div className="dsh-avatar-voice-actions">
      <p className="dsh-avatar-error" role="alert">{t(error)}</p>
      {error === 'fishKeyReadError' && <Button type="button" variant="outline"
        onClick={() => { setAttempt(count => count + 1) }}>{t('retry')}</Button>}
    </div>}
    {notice && <span role="status">{t(notice)}</span>}
  </form>
}
