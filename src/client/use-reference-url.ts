/** Manage a local preview for a reference selected in the workbench. */
import { useEffect, useState } from 'react'

/**
 * Create a browser-local URL and revoke it when the reference changes or the panel closes.
 * @param file - Reference media, or null for an empty preview.
 * @returns The current preview URL once it is available.
 */
export function useReferenceUrl(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!file) { setUrl(null); return }
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  return url
}
