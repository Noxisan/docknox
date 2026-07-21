import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'

/**
 * Keyboard behaviour for a tab list or radio group (§9 — the whole UI is keyboard navigable).
 *
 * These roles are a promise. Announcing "tab list, 4 items" tells the reader that arrow
 * keys move between them and that the group is a single stop in the Tab order; a group
 * that does neither is worse than plain buttons, because it describes an interface the
 * user does not have.
 *
 * `activateOnFocus` is the consequential option:
 *
 *  - **Radio groups set it.** Selection following focus is what the pattern expects, and
 *    changing a theme or a language costs nothing.
 *  - **Tabs here do not.** Each container view is a separate panel that replaces the one
 *    before it — arrowing across the terminal tab with automatic activation would *start a
 *    shell in the container*, and the panel would unmount the very button the user was
 *    arrowing from, dropping their focus. Arrows move focus; Enter or Space commits, which
 *    a button already does natively.
 */
export function useRovingFocus<T extends string>(
  values: readonly T[],
  active: T,
  onSelect: (value: T) => void,
  options: { readonly activateOnFocus?: boolean } = {}
): {
  itemProps: (index: number) => {
    ref: (element: HTMLButtonElement | null) => void
    tabIndex: number
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void
    onFocus: () => void
  }
} {
  const { activateOnFocus = false } = options
  const items = useRef<(HTMLButtonElement | null)[]>([])
  const activeIndex = Math.max(0, values.indexOf(active))
  const [focusIndex, setFocusIndex] = useState(activeIndex)

  // Selection can change from outside the group — a row click, a stopped container closing
  // its terminal — and the Tab stop has to follow it, or the next Tab lands on a stale item.
  useEffect(() => {
    setFocusIndex(activeIndex)
  }, [activeIndex])

  const move = useCallback(
    (index: number) => {
      const bounded = (index + values.length) % values.length
      const value = values[bounded]
      if (value === undefined) return

      setFocusIndex(bounded)
      items.current[bounded]?.focus()
      if (activateOnFocus) onSelect(value)
    },
    [values, activateOnFocus, onSelect]
  )

  const itemProps = useCallback(
    (index: number) => ({
      ref: (element: HTMLButtonElement | null): void => {
        items.current[index] = element
      },
      // Exactly one item is in the Tab order; the rest are reached with arrows.
      tabIndex: index === focusIndex ? 0 : -1,
      onFocus: (): void => {
        // Clicking or shift-tabbing into a different item must move the Tab stop with it.
        setFocusIndex(index)
      },
      onKeyDown: (event: KeyboardEvent<HTMLButtonElement>): void => {
        // Both axes, because the same control reads as a row or a column depending on
        // where it sits, and a user should not have to guess which.
        switch (event.key) {
          case 'ArrowRight':
          case 'ArrowDown':
            event.preventDefault()
            move(index + 1)
            break
          case 'ArrowLeft':
          case 'ArrowUp':
            event.preventDefault()
            move(index - 1)
            break
          case 'Home':
            event.preventDefault()
            move(0)
            break
          case 'End':
            event.preventDefault()
            move(values.length - 1)
            break
          default:
            break
        }
      }
    }),
    [values, focusIndex, move]
  )

  return { itemProps }
}
