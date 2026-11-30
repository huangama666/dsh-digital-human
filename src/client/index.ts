/** Mount the localized digital-human navigation and workbench. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { fishCredentialRef } from '../protocol.ts'
import { FishSettings, type FishCredentialActions } from './FishSettings.tsx'
import { dictionaries, ns, type CopyKey } from './locales.ts'
import styles from './workbench.css?inline'
import { DigitalHumanIcon, Workbench } from './Workbench.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Digital-human workbench and navigation copy. */
    'digital-human': CopyKey
  }
}

/** Client services owning the localized navigation and main content. */
export const inject = ['slots', 'locale', 'remote', 'remote.credentials']

/**
 * Register both contributions for this plugin activation.
 * @param ctx - Client context owning the registrations.
 */
export function apply(ctx: Context): void {
  const panel = ns as MainPanelId
  ctx.effect(() => ctx.locale.register(ns, dictionaries), 'digital-human: dictionaries')
  ctx.effect(() => {
    const stylesheet = document.createElement('style')
    stylesheet.textContent = styles
    document.head.append(stylesheet)
    return () => { stylesheet.remove() }
  }, 'digital-human: workbench styles')
  const t = ctx.locale.bind(ns)
  const onCredentialChange = (listener: () => void) => ctx.remote.$on('credentials/reference-updated', (ref) => {
    if (ref === fishCredentialRef) listener()
  })
  const credentials: FishCredentialActions = {
    async read() {
      const result = await ctx.remote.credentials.describe([fishCredentialRef])
      const status = result.ok ? result.value[fishCredentialRef] : undefined
      if (status === undefined) throw new Error('Fish Audio credential status unavailable')
      return status
    },
    async write(key) {
      const result = key === null
        ? await ctx.remote.credentials.unset(fishCredentialRef)
        : await ctx.remote.credentials.set(fishCredentialRef, key)
      if (!result.ok) throw new Error('Fish Audio credential change failed')
    },
  }
  ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main', key: panel, locale: ns, inject: () => ({ onCredentialChange }),
  }, Workbench)), 'digital-human: main panel')
  ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist', id: panel, order: 30, locale: ns, label: () => t('title'),
  }, DigitalHumanIcon)), 'digital-human: navigation')
  ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section', id: ns, order: 62, label: () => t('title'), locale: ns, inject: () => ({ credentials }),
  }, FishSettings)), 'digital-human: settings')
}
