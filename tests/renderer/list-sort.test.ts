import { describe, expect, it } from 'vitest'
import type { ImageSummary } from '../../src/shared/types/image'
import type { VolumeSummary } from '../../src/shared/types/volume'
import type { NetworkSummary } from '../../src/shared/types/network'
import { sortImages } from '../../src/renderer/src/features/images/sort'
import { sortVolumes } from '../../src/renderer/src/features/volumes/sort'
import { sortNetworks } from '../../src/renderer/src/features/networks/sort'

/**
 * Ordering the image, volume and network lists (§11).
 *
 * These sorts were lifted out of their pages into pure functions so they could be pinned
 * down here. The property that matters across all three: a run of equal rows keeps a fixed
 * order regardless of the arrow direction, so a live-refreshing list never jitters between
 * two rows that compare the same.
 */

function image(over: Partial<ImageSummary> & { id: string }): ImageSummary {
  return {
    shortId: over.id.slice(0, 12),
    tags: [],
    digests: [],
    createdAtMs: 0,
    sizeBytes: 0,
    sharedSizeBytes: -1,
    containerCount: 0,
    unused: false,
    dangling: false,
    recoverable: true,
    ...over
  }
}

function volume(over: Partial<VolumeSummary> & { name: string }): VolumeSummary {
  return {
    driver: 'local',
    mountpoint: `/var/lib/docker/volumes/${over.name}`,
    createdAtMs: 0,
    sizeBytes: 0,
    usedBy: [],
    inUse: false,
    anonymous: false,
    ...over
  }
}

function network(over: Partial<NetworkSummary> & { name: string }): NetworkSummary {
  return {
    id: over.name,
    shortId: over.name.slice(0, 12),
    driver: 'bridge',
    scope: 'local',
    internal: false,
    ipv6: false,
    createdAtMs: 0,
    subnets: [],
    attached: [],
    inUse: false,
    predefined: false,
    ...over
  }
}

describe('sortImages', () => {
  it('orders by size, largest first when descending', () => {
    const items = [
      image({ id: 'small', sizeBytes: 10 }),
      image({ id: 'big', sizeBytes: 900 }),
      image({ id: 'mid', sizeBytes: 100 })
    ]
    expect(
      sortImages(items, { sortKey: 'size', ascending: false, locale: 'en' }).map((i) => i.id)
    ).toEqual(['big', 'mid', 'small'])
  })

  it('names an image by its first tag, and falls back to the short id when untagged', () => {
    const items = [
      image({ id: 'sha256:zzz', shortId: 'zzz' }),
      image({ id: 'sha256:app', tags: [{ repository: 'app', tag: 'latest' }] })
    ]
    expect(
      sortImages(items, { sortKey: 'name', ascending: true, locale: 'en' }).map((i) => i.id)
    ).toEqual(['sha256:app', 'sha256:zzz'])
  })

  it('breaks equal sizes by name, and keeps that order when the direction flips', () => {
    const items = [
      image({ id: 'sha256:b', tags: [{ repository: 'beta', tag: 'v1' }], sizeBytes: 50 }),
      image({ id: 'sha256:a', tags: [{ repository: 'alpha', tag: 'v1' }], sizeBytes: 50 })
    ]
    const asc = sortImages(items, { sortKey: 'size', ascending: true, locale: 'en' })
    const desc = sortImages(items, { sortKey: 'size', ascending: false, locale: 'en' })
    expect(asc.map((i) => i.id)).toEqual(['sha256:a', 'sha256:b'])
    expect(desc.map((i) => i.id)).toEqual(['sha256:a', 'sha256:b'])
  })
})

describe('sortVolumes', () => {
  it('orders by size, treating an uncomputed size as zero', () => {
    const items = [
      volume({ name: 'known', sizeBytes: 500 }),
      volume({ name: 'unknown', sizeBytes: undefined }),
      volume({ name: 'small', sizeBytes: 5 })
    ]
    // Descending: the two known sizes lead, the uncomputed (zero) one sinks last.
    expect(
      sortVolumes(items, { sortKey: 'size', ascending: false, locale: 'en' }).map((v) => v.name)
    ).toEqual(['known', 'small', 'unknown'])
  })

  it('breaks equal sizes by name independent of direction', () => {
    const items = [volume({ name: 'beta', sizeBytes: 5 }), volume({ name: 'alpha', sizeBytes: 5 })]
    for (const ascending of [true, false]) {
      expect(
        sortVolumes(items, { sortKey: 'size', ascending, locale: 'en' }).map((v) => v.name)
      ).toEqual(['alpha', 'beta'])
    }
  })
})

describe('sortNetworks', () => {
  it('orders by driver, then by name within a driver', () => {
    const items = [
      network({ name: 'z-bridge', driver: 'bridge' }),
      network({ name: 'overlay-net', driver: 'overlay' }),
      network({ name: 'a-bridge', driver: 'bridge' })
    ]
    expect(
      sortNetworks(items, { sortKey: 'driver', ascending: true, locale: 'en' }).map((n) => n.name)
    ).toEqual(['a-bridge', 'z-bridge', 'overlay-net'])
  })

  it('keeps same-driver networks in a fixed name order when the direction flips', () => {
    const items = [
      network({ name: 'beta', driver: 'bridge' }),
      network({ name: 'alpha', driver: 'bridge' })
    ]
    // Descending flips the driver comparison, but the equal-driver tie stays A→Z.
    expect(
      sortNetworks(items, { sortKey: 'driver', ascending: false, locale: 'en' }).map((n) => n.name)
    ).toEqual(['alpha', 'beta'])
  })

  it('does not mutate the input array', () => {
    const items = [network({ name: 'b' }), network({ name: 'a' })]
    sortNetworks(items, { sortKey: 'name', ascending: true, locale: 'en' })
    expect(items.map((n) => n.name)).toEqual(['b', 'a'])
  })
})
