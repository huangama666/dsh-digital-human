/**
 * Create a browser-local URL and revoke it when the reference changes or the panel closes.
 * @param file - Reference media, or null for an empty preview.
 * @returns The current preview URL once it is available.
 */
export declare function useReferenceUrl(file: File | null): string | null;
