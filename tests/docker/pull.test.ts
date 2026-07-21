import { describe, expect, it } from 'vitest'
import { createPullTracker, normalizeReference } from '../../src/main/docker/pull'

/**
 * Pull progress and references (§11).
 *
 * The engine's pull output is a stream of per-layer updates that revise themselves, so the
 * aggregation is the part worth pinning: a bar that jumps past 100% or sticks at 0 is the
 * failure mode people actually notice.
 */

describe('createPullTracker', () => {
  it('reports progress as a fraction of all layers', () => {
    const tracker = createPullTracker()

    tracker.push({ id: 'a', progressDetail: { current: 0, total: 100 } })
    expect(tracker.push({ id: 'b', progressDetail: { current: 50, total: 100 } })).toBeCloseTo(0.25)
  })

  it('replaces a layer rather than accumulating when it is re-reported', () => {
    const tracker = createPullTracker()

    tracker.push({ id: 'a', progressDetail: { current: 30, total: 100 } })
    const ratio = tracker.push({ id: 'a', progressDetail: { current: 90, total: 100 } })

    // Summing repeats would put a single-layer pull past 100%.
    expect(ratio).toBeCloseTo(0.9)
  })

  it('ignores frames with no measurable progress', () => {
    const tracker = createPullTracker()

    expect(tracker.push({ status: 'Pulling fs layer', id: 'a' })).toBeUndefined()
    expect(tracker.push({ id: 'a', progressDetail: { current: 5, total: 0 } })).toBeUndefined()
  })

  it('never exceeds one', () => {
    const tracker = createPullTracker()

    expect(tracker.push({ id: 'a', progressDetail: { current: 200, total: 100 } })).toBe(1)
  })
})

describe('normalizeReference', () => {
  it('defaults a bare name to latest', () => {
    // Without a tag the engine would pull every tag in the repository.
    expect(normalizeReference('nginx')).toEqual({ reference: 'nginx:latest', tag: 'latest' })
  })

  it('keeps an explicit tag', () => {
    expect(normalizeReference('nginx:1.27')).toEqual({ reference: 'nginx:1.27', tag: '1.27' })
  })

  it('does not mistake a registry port for a tag', () => {
    expect(normalizeReference('localhost:5000/app')).toEqual({
      reference: 'localhost:5000/app:latest',
      tag: 'latest'
    })
  })

  it('leaves a digest pin exactly as given', () => {
    const pinned = 'nginx@sha256:aaaa'

    expect(normalizeReference(pinned)).toEqual({ reference: pinned, tag: '' })
  })

  it('trims surrounding whitespace from a pasted reference', () => {
    expect(normalizeReference('  nginx:1.27  ').reference).toBe('nginx:1.27')
  })
})
