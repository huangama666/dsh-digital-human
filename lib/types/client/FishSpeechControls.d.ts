/** Edit and audition Fish Audio settings and save them as reusable presets. */
import { type ReactNode } from 'react';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
import { type FishPreviewId } from '../protocol.ts';
/** Identifies the prepared narration and the script read in the preview. */
export interface FishPreview {
    readonly id: FishPreviewId;
    readonly text: string;
}
interface Props extends PropsLocale<'digital-human'> {
    readonly script: string;
    readonly disabled: boolean;
    readonly referenceId: string;
    readonly voicesRevision: number;
    readonly preview: FishPreview | null;
    readonly onPreview: (preview: FishPreview | null) => void;
    readonly onVoice: (referenceId: string) => void;
}
/**
 * Render controls for one Fish Audio draft and its matching audio preview.
 * @param props - The current script, preview and localized controls.
 * @returns The synthesis controls and local preset editor.
 */
export declare function FishSpeechControls({ t, script, disabled, referenceId, voicesRevision, preview, onPreview, onVoice }: Props): ReactNode;
export {};
