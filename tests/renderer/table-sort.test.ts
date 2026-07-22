import { describe, expect, it } from 'vitest'
import { nextSort } from '../../src/renderer/src/hooks/useTableSort'

/**
 * The rule every resource list obeys when a column header is clicked (§11).
 *
 * This was hand-written identically in four pages; pulling it into one pure function is only
 * safe if the rule is pinned down, so it is here rather than trusted four times over.
 */

// Stands in for a per-list DEFAULT_ASCENDING: names read A→Z, sizes and dates most-useful first.
const defaults = { name: true, size: false, created: false } as const

describe('nextSort', () => {
  it('flips direction when the already-active column is clicked again', () => {
    expect(nextSort({ sortKey: 'size', ascending: false }, 'size', defaults)).toEqual({
      sortKey: 'size',
      ascending: true
    })
    expect(nextSort({ sortKey: 'size', ascending: true }, 'size', defaults)).toEqual({
      sortKey: 'size',
      ascending: false
    })
  })

  it('jumps to a new column at that column’s natural default direction', () => {
    expect(nextSort({ sortKey: 'size', ascending: true }, 'name', defaults)).toEqual({
      sortKey: 'name',
      ascending: true
    })
    expect(nextSort({ sortKey: 'name', ascending: true }, 'created', defaults)).toEqual({
      sortKey: 'created',
      ascending: false
    })
  })

  it('takes the new column’s default, not the previous column’s direction', () => {
    // size is showing descending; clicking created must land on created's own default
    // (also descending here) by rule, never by carrying the old direction across.
    expect(nextSort({ sortKey: 'size', ascending: false }, 'created', defaults)).toEqual({
      sortKey: 'created',
      ascending: false
    })
    // And a column whose default differs is reset, not inherited.
    expect(nextSort({ sortKey: 'size', ascending: false }, 'name', defaults)).toEqual({
      sortKey: 'name',
      ascending: true
    })
  })
})
