import { useCallback, useEffect, useRef, useState } from 'react'

/** How long the "copied" acknowledgement stays up before the control resets. */
export const COPIED_RESET_MS = 1200

/** The slice of the Clipboard API this needs — narrow, so a fake is trivial to pass in tests. */
type ClipboardWriter = Pick<Clipboard, 'writeText'>

/**
 * Put `text` on the clipboard, reporting success rather than throwing. Pure enough to test:
 * the clipboard is a parameter (defaulting to the real one), empty text is refused, and a
 * rejected or absent clipboard resolves to `false` instead of blowing up a click handler.
 */
export async function writeToClipboard(
  text: string,
  clipboard: ClipboardWriter | undefined = globalThis.navigator?.clipboard
): Promise<boolean> {
  if (text.length === 0 || clipboard === undefined) return false
  try {
    await clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/**
 * Copy-to-clipboard with a brief "copied" acknowledgement (§9 — a micro-interaction, not a
 * toast). `copied` flips true on a successful write and clears itself after
 * {@link COPIED_RESET_MS}; the timer is torn down on unmount so a copy just before closing a
 * panel cannot set state on a gone component.
 */
export function useCopy(resetMs = COPIED_RESET_MS): {
  copied: boolean
  copy: (text: string) => Promise<boolean>
} {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(
    () => () => {
      if (timer.current !== undefined) clearTimeout(timer.current)
    },
    []
  )

  const copy = useCallback(
    async (text: string): Promise<boolean> => {
      const ok = await writeToClipboard(text)
      if (!ok) return false
      setCopied(true)
      if (timer.current !== undefined) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        setCopied(false)
      }, resetMs)
      return true
    },
    [resetMs]
  )

  return { copied, copy }
}
