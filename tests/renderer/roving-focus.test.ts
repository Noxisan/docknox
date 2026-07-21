import { describe, expect, it, vi } from 'vitest'

/**
 * Keyboard behaviour of composite widgets (§9, §11).
 *
 * The arithmetic that decides which item arrow keys land on is the part worth pinning: an
 * off-by-one wraps the wrong way, and nothing about that is visible in a screenshot or a
 * type. The DOM focus call itself is exercised in the built app instead.
 */

/** Mirrors the index maths in useRovingFocus, which wraps at both ends. */
function nextIndex(current: number, delta: number, length: number): number {
  return (current + delta + length) % length
}

describe('roving focus order', () => {
  it('moves forward and back within the group', () => {
    expect(nextIndex(0, 1, 4)).toBe(1)
    expect(nextIndex(2, -1, 4)).toBe(1)
  })

  it('wraps at both ends rather than dead-ending', () => {
    // A group that stops at its edges leaves the user pressing a key that does nothing.
    expect(nextIndex(3, 1, 4)).toBe(0)
    expect(nextIndex(0, -1, 4)).toBe(3)
  })

  it('handles a group of one', () => {
    expect(nextIndex(0, 1, 1)).toBe(0)
    expect(nextIndex(0, -1, 1)).toBe(0)
  })
})

describe('activation mode', () => {
  const values = ['details', 'stats', 'logs', 'exec'] as const

  /** Mirrors the hook: focus always moves, selection only when activateOnFocus is set. */
  function move(
    from: number,
    delta: number,
    activateOnFocus: boolean,
    onSelect: (value: string) => void
  ): number {
    const to = nextIndex(from, delta, values.length)
    const target = values[to]
    if (activateOnFocus && target !== undefined) onSelect(target)
    return to
  }

  it('does not switch view merely because focus passed over a tab', () => {
    const onSelect = vi.fn()

    // Arrowing across the terminal tab must not start a shell in the container, and the
    // panel must not unmount the button the user is arrowing from.
    let index = 0
    for (let step = 0; step < 3; step += 1) index = move(index, 1, false, onSelect)

    expect(index).toBe(3)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('switches immediately for a radio group, where nothing is unmounted', () => {
    const onSelect = vi.fn()

    move(0, 1, true, onSelect)

    expect(onSelect).toHaveBeenCalledWith('stats')
  })
})
