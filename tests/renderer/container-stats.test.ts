import { describe, expect, it } from 'vitest'
import { diffTracked } from '../../src/renderer/src/store/container-stats'

/**
 * Reconciling which containers are being sampled (§11).
 *
 * Every subscription is a live connection to the engine, so the cost of getting this wrong
 * is not a wrong number on screen — it is a stream that keeps sampling a container nobody
 * is looking at, or a row that never updates because its stream was dropped and never
 * reopened. Both are invisible until someone goes looking.
 */
describe('diffTracked', () => {
  it('opens streams only for containers that are not already watched', () => {
    expect(diffTracked(['a', 'b'], ['a', 'b', 'c'])).toEqual({ add: ['c'], remove: [] })
  })

  it('closes streams for containers that are gone', () => {
    expect(diffTracked(['a', 'b'], ['a'])).toEqual({ add: [], remove: ['b'] })
  })

  it('leaves an unchanged set completely alone', () => {
    // A re-render with the same containers must not churn live connections.
    expect(diffTracked(['a', 'b'], ['a', 'b'])).toEqual({ add: [], remove: [] })
  })

  it('handles a wholesale swap', () => {
    expect(diffTracked(['a'], ['b'])).toEqual({ add: ['b'], remove: ['a'] })
  })

  it('closes everything when nothing should be watched', () => {
    // Stopping the last running container, or leaving the page.
    expect(diffTracked(['a', 'b'], [])).toEqual({ add: [], remove: ['a', 'b'] })
  })

  it('opens everything from a cold start', () => {
    expect(diffTracked([], ['a', 'b'])).toEqual({ add: ['a', 'b'], remove: [] })
  })

  it('does not ask to open the same container twice', () => {
    // A duplicate in the requested set would otherwise mean two streams for one container.
    expect(diffTracked(['a'], ['a', 'a'])).toEqual({ add: [], remove: [] })
  })
})
