import { describe, expect, it, vi } from 'vitest'
import { writeToClipboard } from '../../src/renderer/src/hooks/useCopy'

/**
 * Writing to the clipboard (§11).
 *
 * A copy fires from a click handler, so it must never throw: a denied or missing clipboard has
 * to come back as a plain `false` the UI can ignore, and an empty value must not be written at
 * all. Those are the branches worth pinning down; the "copied" flash on top of this is a
 * React detail left to the hook.
 */

describe('writeToClipboard', () => {
  it('writes the text and reports success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    await expect(writeToClipboard('sha256:abc', { writeText })).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('sha256:abc')
  })

  it('refuses empty text without touching the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    await expect(writeToClipboard('', { writeText })).resolves.toBe(false)
    expect(writeText).not.toHaveBeenCalled()
  })

  it('reports failure when there is no clipboard available', async () => {
    await expect(writeToClipboard('x', undefined)).resolves.toBe(false)
  })

  it('turns a rejected write into a false rather than throwing', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    await expect(writeToClipboard('x', { writeText })).resolves.toBe(false)
  })
})
