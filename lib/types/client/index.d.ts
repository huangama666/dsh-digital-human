/** Mount the localized digital-human navigation and workbench. */
import type { Context } from '@deepseek-ai/cordis';
import { type CopyKey } from './locales.ts';
declare module '@deepseek-ai/dsh-client-ui-slots' {
    interface LocaleNamespaceMap {
        /** Digital-human workbench and navigation copy. */
        'digital-human': CopyKey;
    }
}
/** Client services owning the localized navigation and main content. */
export declare const inject: string[];
/**
 * Register both contributions for this plugin activation.
 * @param ctx - Client context owning the registrations.
 */
export declare function apply(ctx: Context): void;
