import { useEffect } from 'react'

/**
 * Closes a panel when Escape is pressed — but only when Escape is actually free (§9).
 *
 * Escape is the most overloaded key in a desktop interface, and a window-level listener
 * claims it unconditionally. Two cases where that is wrong:
 *
 *  - **A modal is open.** A modal dialog makes everything behind it inert, and Escape
 *    belongs to the dialog. Dismissing a modal should not also dismiss the panel behind it,
 *    which the user cannot even see.
 *  - **Focus is in a form control.** Escape already means something there — clearing a
 *    search box, abandoning a select — and stealing it closes the panel the user was
 *    filling in.
 *
 * Anything with its own claim on Escape, like a terminal, should handle it directly rather
 * than reaching for this.
 */
export function useEscapeToClose(onClose: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return

      // `dialog[open]` covers both modal and non-modal dialogs; either way something in
      // front of the panel is a better owner of this keypress.
      if (document.querySelector('dialog[open]') !== null) return

      const target = event.target
      if (target instanceof Element && target.closest('input, textarea, select') !== null) return

      onClose()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])
}
