import { describe, expect, it } from 'vitest'
import type { ContainerState, ContainerSummary } from '../../src/shared/types/container'
import type { ContainerStats } from '../../src/shared/types/stream'
import {
  DEFAULT_ASCENDING,
  sortContainers,
  type SortKey
} from '../../src/renderer/src/features/containers/sort'

/**
 * Ordering the container list (§11).
 *
 * The sort is what an operator scans down, so its guarantees matter: it must be total over
 * every column, deterministic for equal rows, and — for the load column, which reads live
 * samples — it must never let a container without a reading jump the queue just because the
 * arrow was flipped.
 */

function container(over: Partial<ContainerSummary> & { id: string }): ContainerSummary {
  return {
    shortId: over.id.slice(0, 12),
    name: over.id,
    image: 'img',
    imageId: 'sha256:img',
    command: '',
    createdAtMs: 0,
    state: 'running' as ContainerState,
    statusText: '',
    health: 'none',
    ports: [],
    mounts: [],
    networks: [],
    hasNamedVolumes: false,
    ...over
  }
}

function stats(cpuPercent: number): ContainerStats {
  return {
    cpuPercent,
    memoryBytes: 0,
    memoryLimitBytes: 0,
    memoryPercent: 0,
    networkRxBytes: 0,
    networkTxBytes: 0,
    blockReadBytes: 0,
    blockWriteBytes: 0,
    pids: 0,
    sampledAtMs: 0
  }
}

const ctx = (
  over: Partial<Parameters<typeof sortContainers>[1]>
): Parameters<typeof sortContainers>[1] => ({
  sortKey: 'name',
  ascending: true,
  locale: 'en',
  samples: new Map(),
  ...over
})

const names = (items: readonly ContainerSummary[]): string[] => items.map((c) => c.name)

describe('sortContainers', () => {
  it('orders by name and reverses when descending', () => {
    const items = [
      container({ id: 'charlie' }),
      container({ id: 'alpha' }),
      container({ id: 'bravo' })
    ]
    expect(names(sortContainers(items, ctx({ sortKey: 'name', ascending: true })))).toEqual([
      'alpha',
      'bravo',
      'charlie'
    ])
    expect(names(sortContainers(items, ctx({ sortKey: 'name', ascending: false })))).toEqual([
      'charlie',
      'bravo',
      'alpha'
    ])
  })

  it('orders by state with running before exited, then by name within a state', () => {
    const items = [
      container({ id: 'z-exited', state: 'exited' }),
      container({ id: 'b-running', state: 'running' }),
      container({ id: 'a-exited', state: 'exited' }),
      container({ id: 'a-running', state: 'running' })
    ]
    expect(names(sortContainers(items, ctx({ sortKey: 'state', ascending: true })))).toEqual([
      'a-running',
      'b-running',
      'a-exited',
      'z-exited'
    ])
  })

  it('orders by creation time', () => {
    const items = [
      container({ id: 'new', createdAtMs: 300 }),
      container({ id: 'old', createdAtMs: 100 }),
      container({ id: 'mid', createdAtMs: 200 })
    ]
    expect(names(sortContainers(items, ctx({ sortKey: 'created', ascending: true })))).toEqual([
      'old',
      'mid',
      'new'
    ])
  })

  it('orders by load, highest first when descending', () => {
    const items = [container({ id: 'idle' }), container({ id: 'hot' }), container({ id: 'busy' })]
    const samples = new Map([
      ['idle', stats(0.5)],
      ['hot', stats(90)],
      ['busy', stats(40)]
    ])
    expect(
      names(sortContainers(items, ctx({ sortKey: 'load', ascending: false, samples })))
    ).toEqual(['hot', 'busy', 'idle'])
  })

  it('sinks containers without a sample to the bottom whichever way the column points', () => {
    const items = [
      container({ id: 'stopped' }),
      container({ id: 'hot' }),
      container({ id: 'cool' })
    ]
    const samples = new Map([
      ['hot', stats(90)],
      ['cool', stats(10)]
    ])
    // Descending: hot, cool, then the unsampled one last.
    expect(
      names(sortContainers(items, ctx({ sortKey: 'load', ascending: false, samples })))
    ).toEqual(['hot', 'cool', 'stopped'])
    // Ascending: cool, hot — and the unsampled one is still last, not first.
    expect(
      names(sortContainers(items, ctx({ sortKey: 'load', ascending: true, samples })))
    ).toEqual(['cool', 'hot', 'stopped'])
  })

  it('breaks equal loads by name so the order never jitters between samples', () => {
    const items = [container({ id: 'beta' }), container({ id: 'alpha' })]
    const samples = new Map([
      ['beta', stats(50)],
      ['alpha', stats(50)]
    ])
    expect(
      names(sortContainers(items, ctx({ sortKey: 'load', ascending: false, samples })))
    ).toEqual(['alpha', 'beta'])
  })

  it('does not mutate the input array', () => {
    const items = [container({ id: 'b' }), container({ id: 'a' })]
    const before = names(items)
    sortContainers(items, ctx({ sortKey: 'name' }))
    expect(names(items)).toEqual(before)
  })

  it('opens the load column highest-first, and the other columns in their natural order', () => {
    const expected: Record<SortKey, boolean> = {
      name: true,
      state: true,
      created: true,
      load: false
    }
    expect(DEFAULT_ASCENDING).toEqual(expected)
  })
})
