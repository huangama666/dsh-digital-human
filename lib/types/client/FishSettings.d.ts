/** Manage the Fish Audio credential from the Harness Settings dialog. */
import { type ReactNode } from 'react';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
interface CredentialStatus {
    readonly configured: boolean;
    readonly source?: string;
    readonly writable: boolean;
}
/** Settings actions backed by the native credentials Remote. */
export interface FishCredentialActions {
    /** Read UI-safe credentials metadata. */
    read: () => Promise<CredentialStatus>;
    /** Store a replacement value or remove the saved value. */
    write: (key: string | null) => Promise<void>;
}
interface Props extends PropsLocale<'digital-human'> {
    readonly credentials: FishCredentialActions;
}
/**
 * Render the host-owned secret's presence and write controls.
 * @param props - Localized copy and credential operations.
 * @returns The Fish Audio Settings section.
 */
export declare function FishSettings({ t, credentials }: Props): ReactNode;
export {};
