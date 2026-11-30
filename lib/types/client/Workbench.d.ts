/** Local render form, cancellable progress polling and streamed MP4 preview. */
import { type ReactNode } from 'react';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
interface WorkbenchProps extends PropsLocale<'digital-human'> {
    readonly onCredentialChange: (listener: () => void) => () => void;
}
/**
 * Render the sidebar's shared user glyph.
 * @param props - Requested icon dimensions.
 * @returns The digital-human navigation glyph.
 */
export declare function DigitalHumanIcon({ size }: PropsRuntime<'sidebar.panellist'>): ReactNode;
/**
 * Render the local full-frame workbench.
 * @param props - Plugin-localized copy.
 * @returns Workbench panel.
 */
export declare function Workbench({ t, onCredentialChange }: WorkbenchProps): ReactNode;
export {};
