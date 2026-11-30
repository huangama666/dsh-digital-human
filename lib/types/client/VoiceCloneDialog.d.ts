/** Reference audio and transcript form for Qwen and Fish Audio voice cloning. */
import { type ReactNode } from 'react';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
import { type CloneVoice, type FishVoice, type SpeechProvider } from '../protocol.ts';
type Props = PropsLocale<'digital-human'> & {
    provider: SpeechProvider;
    onClose: (refresh: boolean) => void;
    onCreated: (voice: CloneVoice | FishVoice) => void;
};
/**
 * Store a cloned voice with the selected provider and return it to the workbench.
 * @param props - Localized labels, close action and successful selection callback.
 * @returns The recording and upload dialog.
 */
export declare function VoiceCloneDialog({ t, provider, onClose, onCreated }: Props): ReactNode;
export {};
