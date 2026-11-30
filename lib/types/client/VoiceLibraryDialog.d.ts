/** Management dialog for the selected provider's clone library. */
import { type ReactNode } from 'react';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
import { type CloneVoice, type FishVoice, type SpeechProvider } from '../protocol.ts';
type Props = PropsLocale<'digital-human'> & {
    provider: SpeechProvider;
    onClose: () => void;
    onChanged: (removed?: CloneVoice | FishVoice) => void;
};
/**
 * List saved clones and persist edits to their names or reference recordings.
 * @param props - Localized labels, dialog close and workbench refresh callbacks.
 * @returns The voice library dialog.
 */
export declare function VoiceLibraryDialog({ t, provider, onClose, onChanged }: Props): ReactNode;
export {};
