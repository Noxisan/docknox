import { describe, expect, it } from 'vitest'
import {
  countVolumeUsage,
  createVolumeService,
  isAnonymous,
  mapVolume,
  type RawVolume
} from '../../src/main/docker/volumes'
import { DangerGuard } from '../../src/main/docker/guard/danger-guard'
import type { EngineHandle } from '../../src/main/docker/connection'
import type { VolumeSummary } from '../../src/shared/types/volume'

/**
 * Volume service (§6, §7, §11).
 *
 * A volume is the one resource whose removal is unrecoverable, so these tests are less
 * about mapping and more about the guard: that every target is marked as destroying data,
 * that a prune names what it takes, and that nothing reaches the engine unconfirmed.
 */

const rawVolume: RawVolume = {
  Name: 'shop_mysql_data',
  Driver: 'local',
  Mountpoint: '/var/lib/docker/volumes/shop_mysql_data/_data',
  CreatedAt: '2026-06-01T10:00:00Z',
  Labels: { 'com.docker.compose.project': 'shop', 'com.docker.compose.volume': 'data' }
}

const ANON = 'a'.repeat(64)

describe('isAnonymous', () => {
  it('recognises the engine-generated 64-character id', () => {
    expect(isAnonymous(ANON)).toBe(true)
  })

  it('does not mistake a named volume for one', () => {
    expect(isAnonymous('shop_mysql_data')).toBe(false)
    // Same length but not hex, so not an engine id.
    expect(isAnonymous('z'.repeat(64))).toBe(false)
  })
})

describe('countVolumeUsage', () => {
  it('maps volumes to the containers mounting them', () => {
    const usage = countVolumeUsage([
      {
        Names: ['/shop-mysql-1'],
        Mounts: [{ Type: 'volume', Name: 'shop_mysql_data' }]
      },
      {
        Names: ['/backup'],
        Mounts: [{ Type: 'volume', Name: 'shop_mysql_data' }]
      }
    ])

    expect(usage.get('shop_mysql_data')).toEqual(['shop-mysql-1', 'backup'])
  })

  it('ignores bind mounts, which are host paths rather than volumes', () => {
    const usage = countVolumeUsage([
      { Names: ['/web'], Mounts: [{ Type: 'bind', Source: '/srv/app', Name: 'app' }] }
    ])

    expect(usage.size).toBe(0)
  })

  it('counts a container mounting the same volume twice only once', () => {
    const usage = countVolumeUsage([
      {
        Names: ['/web'],
        Mounts: [
          { Type: 'volume', Name: 'data' },
          { Type: 'volume', Name: 'data' }
        ]
      }
    ])

    expect(usage.get('data')).toEqual(['web'])
  })
})

describe('mapVolume', () => {
  it('maps a compose volume onto the view model', () => {
    const volume = mapVolume(rawVolume)

    expect(volume.name).toBe('shop_mysql_data')
    expect(volume.driver).toBe('local')
    expect(volume.createdAtMs).toBe(Date.parse('2026-06-01T10:00:00Z'))
    expect(volume.compose).toEqual({ project: 'shop', volume: 'data' })
    expect(volume.anonymous).toBe(false)
  })

  it('reports usage from the container list', () => {
    const usage = new Map([['shop_mysql_data', ['shop-mysql-1']]])
    const volume = mapVolume(rawVolume, usage)

    expect(volume.usedBy).toEqual(['shop-mysql-1'])
    expect(volume.inUse).toBe(true)
  })

  it('leaves size undefined when the engine has not computed it', () => {
    // Zero would read as "empty" in the UI, which is a claim the engine never made.
    expect(mapVolume(rawVolume).sizeBytes).toBeUndefined()
    expect(mapVolume({ ...rawVolume, UsageData: { Size: -1 } }).sizeBytes).toBeUndefined()
  })

  it('takes a size from disk usage when it is available', () => {
    const sizes = new Map([['shop_mysql_data', 4_200_000]])

    expect(mapVolume(rawVolume, new Map(), sizes).sizeBytes).toBe(4_200_000)
  })

  it('flags an engine-generated volume as anonymous', () => {
    expect(mapVolume({ ...rawVolume, Name: ANON, Labels: null }).anonymous).toBe(true)
  })

  it('survives an empty payload', () => {
    const volume = mapVolume({})

    expect(volume.name).toBe('')
    expect(volume.createdAtMs).toBe(0)
    expect(volume.compose).toBeUndefined()
  })
})

/* -------------------------------------------------------------- guarded removal */

function fakeHandle(failOn?: string): {
  handle: EngineHandle
  removed: string[]
} {
  const removed: string[] = []

  const handle = {
    client: {
      getVolume: (name: string) => ({
        remove: async () => {
          if (name === failOn)
            throw Object.assign(new Error('volume is in use'), { statusCode: 409 })
          removed.push(name)
        }
      })
    }
  } as unknown as EngineHandle

  return { handle, removed }
}

const named = mapVolume(rawVolume, new Map([['shop_mysql_data', ['shop-mysql-1']]]))
const orphan = mapVolume({ ...rawVolume, Name: 'old_data', Labels: null })
const anonymous = mapVolume({ ...rawVolume, Name: ANON, Labels: null })
const known: readonly VolumeSummary[] = [named, orphan, anonymous]

describe('volume removal is guarded', () => {
  it('does not touch the engine when a plan is only proposed', () => {
    const guard = new DangerGuard()
    const service = createVolumeService(guard)
    const { handle, removed } = fakeHandle()

    service.proposeRemove(handle, { names: [orphan.name] }, known)

    expect(removed).toEqual([])
    expect(guard.pendingCount()).toBe(1)
  })

  it('marks every volume as destroying data, without exception', () => {
    const service = createVolumeService(new DangerGuard())
    const { handle } = fakeHandle()

    const plan = service.proposeRemove(handle, { names: [orphan.name, anonymous.name] }, known)

    // There is no recoverable volume removal, so no target may claim otherwise.
    expect(plan.targets.every((target) => target.destroysData)).toBe(true)
    expect(plan.destroysData).toBe(true)
  })

  it('names the containers that would lose their storage', () => {
    const service = createVolumeService(new DangerGuard())
    const { handle } = fakeHandle()

    const plan = service.proposeRemove(handle, { names: [named.name] }, known)

    expect(plan.summaryKey).toBe('danger.volume.removeInUse')
    expect(plan.summaryParams['containers']).toBe('shop-mysql-1')
    expect(plan.targets[0]?.detail).toBe('shop-mysql-1')
  })

  it('uses the plain wording when nothing is using the volume', () => {
    const service = createVolumeService(new DangerGuard())
    const { handle } = fakeHandle()

    const plan = service.proposeRemove(handle, { names: [orphan.name] }, known)

    expect(plan.summaryKey).toBe('danger.volume.remove')
  })

  it('removes exactly the confirmed volumes', async () => {
    const guard = new DangerGuard()
    const service = createVolumeService(guard)
    const { handle, removed } = fakeHandle()

    const plan = service.proposeRemove(handle, { names: [orphan.name] }, known)
    const outcome = await guard.confirm(plan.token)

    expect(removed).toEqual([orphan.name])
    expect(outcome.ok && outcome.value.succeeded).toEqual([orphan.name])
  })

  it('reports a refusal instead of hiding it', async () => {
    const guard = new DangerGuard()
    const service = createVolumeService(guard)
    const { handle } = fakeHandle(named.name)

    const plan = service.proposeRemove(handle, { names: [named.name, orphan.name] }, known)
    const outcome = await guard.confirm(plan.token)

    expect(outcome.ok).toBe(true)
    if (outcome.ok) {
      expect(outcome.value.failed.map((f) => f.id)).toEqual([named.name])
      expect(outcome.value.succeeded).toEqual([orphan.name])
    }
  })

  it('deletes nothing when the plan is cancelled', async () => {
    const guard = new DangerGuard()
    const service = createVolumeService(guard)
    const { handle, removed } = fakeHandle()

    const plan = service.proposeRemove(handle, { names: [orphan.name] }, known)
    guard.cancel(plan.token)

    expect((await guard.confirm(plan.token)).ok).toBe(false)
    expect(removed).toEqual([])
  })
})

describe('volume prune enumerates before it deletes', () => {
  it('takes only unused anonymous volumes in the anonymous scope', () => {
    const service = createVolumeService(new DangerGuard())
    const { handle } = fakeHandle()

    const plan = service.proposePrune(handle, 'anonymous', known)

    expect(plan.targets.map((target) => target.id)).toEqual([anonymous.name])
  })

  it('takes every unmounted volume in the unused scope, including named ones', () => {
    const service = createVolumeService(new DangerGuard())
    const { handle } = fakeHandle()

    const plan = service.proposePrune(handle, 'unused', known)

    // The in-use volume is excluded; the rest are named individually (§7).
    expect(plan.targets.map((target) => target.id)).toEqual([orphan.name, anonymous.name])
    expect(plan.summaryParams['named']).toBe(1)
  })

  it('never claims to free bytes it has not measured', () => {
    const service = createVolumeService(new DangerGuard())
    const { handle } = fakeHandle()

    const plan = service.proposePrune(handle, 'unused', known)

    // Sizes are unknown here, so the summary must not invent a figure.
    expect(plan.summaryParams['bytes']).toBe(0)
  })

  it('reports the total when every size is known', () => {
    const sizes = new Map([
      ['old_data', 1_000],
      [ANON, 2_000]
    ])
    const measured = [
      named,
      mapVolume({ ...rawVolume, Name: 'old_data', Labels: null }, new Map(), sizes),
      mapVolume({ ...rawVolume, Name: ANON, Labels: null }, new Map(), sizes)
    ]

    const service = createVolumeService(new DangerGuard())
    const { handle } = fakeHandle()
    const plan = service.proposePrune(handle, 'unused', measured)

    expect(plan.summaryParams['bytes']).toBe(3_000)
  })

  it('deletes exactly the enumerated targets', async () => {
    const guard = new DangerGuard()
    const service = createVolumeService(guard)
    const { handle, removed } = fakeHandle()

    const plan = service.proposePrune(handle, 'anonymous', known)
    await guard.confirm(plan.token)

    expect(removed).toEqual([anonymous.name])
  })
})

describe('volume list', () => {
  it('degrades to unknown sizes when disk usage fails', async () => {
    const service = createVolumeService(new DangerGuard())
    const handle = {
      client: {
        listVolumes: async () => ({ Volumes: [rawVolume] }),
        listContainers: async () => [],
        df: async () => {
          throw new Error('df timed out')
        }
      }
    } as unknown as EngineHandle

    const result = await service.list(handle)

    // Knowing which volumes exist matters more than knowing how large they are.
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value[0]?.sizeBytes).toBeUndefined()
  })

  it('returns a typed error when the socket is gone', async () => {
    const service = createVolumeService(new DangerGuard())
    const handle = {
      client: {
        listVolumes: async () => {
          throw Object.assign(new Error('connect ENOENT'), { code: 'ENOENT' })
        },
        listContainers: async () => [],
        df: async () => ({})
      }
    } as unknown as EngineHandle

    const result = await service.list(handle)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.category).toBe('connection')
  })
})

describe('volume create', () => {
  function createHandle(): {
    handle: EngineHandle
    created: { Name?: string }[]
  } {
    const created: { Name?: string }[] = []
    const handle = {
      client: {
        createVolume: async (opts: { Name?: string }) => {
          created.push(opts)
          return {
            Name: opts.Name,
            Driver: 'local',
            Mountpoint: `/var/lib/docker/volumes/${opts.Name}/_data`
          }
        }
      }
    } as unknown as EngineHandle
    return { handle, created }
  }

  it('creates the named volume and maps it back with no usage or size', async () => {
    const service = createVolumeService(new DangerGuard())
    const { handle, created } = createHandle()

    const result = await service.create(handle, { name: 'app-data' })

    expect(created).toEqual([{ Name: 'app-data' }])
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.name).toBe('app-data')
      expect(result.value.driver).toBe('local')
      expect(result.value.usedBy).toEqual([])
      expect(result.value.inUse).toBe(false)
      expect(result.value.sizeBytes).toBeUndefined()
    }
  })

  it('surfaces an engine failure as an error result rather than throwing', async () => {
    const service = createVolumeService(new DangerGuard())
    const handle = {
      client: {
        createVolume: async () => {
          throw Object.assign(new Error('name already in use'), { statusCode: 409 })
        }
      }
    } as unknown as EngineHandle

    const result = await service.create(handle, { name: 'taken' })
    expect(result.ok).toBe(false)
  })
})
