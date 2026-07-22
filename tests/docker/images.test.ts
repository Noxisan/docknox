import { describe, expect, it, vi } from 'vitest'
import {
  cleanHistoryCommand,
  countImageUsage,
  createImageService,
  displayName,
  mapHistoryLayer,
  mapImage,
  parseImageRef,
  type RawImage
} from '../../src/main/docker/images'
import { DangerGuard } from '../../src/main/docker/guard/danger-guard'
import type { EngineHandle } from '../../src/main/docker/connection'
import type { ImageSummary } from '../../src/shared/types/image'

/**
 * Image service (§6, §7, §11).
 *
 * Two things are being pinned here: that raw Engine payloads become honest view models,
 * and that nothing an image service can do reaches the daemon without a confirmed plan
 * that enumerated exactly what it would delete.
 */

const rawImage: RawImage = {
  Id: 'sha256:8f2a1b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8',
  ParentId: '',
  RepoTags: ['nginx:1.27', 'nginx:latest'],
  RepoDigests: ['nginx@sha256:aaaa'],
  Created: 1_750_000_000,
  Size: 187_000_000,
  SharedSize: 12_000_000
}

describe('parseImageRef', () => {
  it('splits a plain repository and tag', () => {
    expect(parseImageRef('nginx:1.27')).toEqual({ repository: 'nginx', tag: '1.27' })
  })

  it('defaults an untagged reference to latest, the way the engine resolves it', () => {
    expect(parseImageRef('nginx')).toEqual({ repository: 'nginx', tag: 'latest' })
  })

  it('does not mistake a registry port for a tag', () => {
    expect(parseImageRef('localhost:5000/team/app:2.1')).toEqual({
      repository: 'localhost:5000/team/app',
      tag: '2.1'
    })
    expect(parseImageRef('localhost:5000/team/app')).toEqual({
      repository: 'localhost:5000/team/app',
      tag: 'latest'
    })
  })

  it('rejects the engine placeholder for an untagged image', () => {
    expect(parseImageRef('<none>:<none>')).toBeUndefined()
    expect(parseImageRef('nginx:<none>')).toBeUndefined()
    expect(parseImageRef('')).toBeUndefined()
  })
})

describe('countImageUsage', () => {
  it('counts containers per image id', () => {
    const counts = countImageUsage([
      { ImageID: 'sha256:a' },
      { ImageID: 'sha256:a' },
      { ImageID: 'sha256:b' },
      { ImageID: '' },
      {}
    ])

    expect(counts.get('sha256:a')).toBe(2)
    expect(counts.get('sha256:b')).toBe(1)
    expect(counts.size).toBe(2)
  })
})

describe('mapImage', () => {
  it('maps a tagged image onto the view model', () => {
    const image = mapImage(rawImage)

    expect(image.shortId).toBe('8f2a1b3c4d5e')
    expect(image.tags).toEqual([
      { repository: 'nginx', tag: '1.27' },
      { repository: 'nginx', tag: 'latest' }
    ])
    expect(image.digests).toEqual(['nginx@sha256:aaaa'])
    expect(image.createdAtMs).toBe(1_750_000_000_000)
    expect(image.sizeBytes).toBe(187_000_000)
    expect(image.dangling).toBe(false)
  })

  it('marks an untagged image as dangling', () => {
    const image = mapImage({ ...rawImage, RepoTags: ['<none>:<none>'], RepoDigests: [] })

    expect(image.dangling).toBe(true)
    expect(image.tags).toEqual([])
  })

  it('treats a null RepoTags the same as no tags', () => {
    expect(mapImage({ ...rawImage, RepoTags: null }).dangling).toBe(true)
  })

  it('counts usage from the container list and derives unused from it', () => {
    const usage = new Map([[rawImage.Id ?? '', 3]])

    expect(mapImage(rawImage, usage).containerCount).toBe(3)
    expect(mapImage(rawImage, usage).unused).toBe(false)
    expect(mapImage(rawImage).unused).toBe(true)
  })

  it('calls an image with a registry digest recoverable', () => {
    expect(mapImage(rawImage).recoverable).toBe(true)
  })

  it('calls a locally built image unrecoverable', () => {
    // No digest means no registry holds these bytes: removing it is final.
    expect(mapImage({ ...rawImage, RepoDigests: [] }).recoverable).toBe(false)
    expect(mapImage({ ...rawImage, RepoDigests: ['<none>@<none>'] }).recoverable).toBe(false)
  })

  it('reports an uncomputed shared size as -1 rather than zero', () => {
    const { SharedSize: _omitted, ...withoutSharedSize } = rawImage

    // Zero would claim "shares nothing", which is a different statement from "unknown".
    expect(mapImage(withoutSharedSize).sharedSizeBytes).toBe(-1)
  })

  it('survives an empty payload', () => {
    const image = mapImage({})

    expect(image.id).toBe('')
    expect(image.tags).toEqual([])
    expect(image.sizeBytes).toBe(0)
  })
})

describe('displayName', () => {
  it('prefers the first tag', () => {
    expect(displayName(mapImage(rawImage))).toBe('nginx:1.27')
  })

  it('falls back to the short id for an untagged image', () => {
    expect(displayName(mapImage({ ...rawImage, RepoTags: [] }))).toBe('8f2a1b3c4d5e')
  })
})

/* ------------------------------------------------------------- guarded removal */

function fakeHandle(remove: (id: string) => Promise<void>): {
  handle: EngineHandle
  removed: string[]
  forced: boolean[]
} {
  const removed: string[] = []
  const forced: boolean[] = []

  const handle = {
    client: {
      getImage: (id: string) => ({
        remove: async (options: { force: boolean }) => {
          removed.push(id)
          forced.push(options.force)
          await remove(id)
        }
      })
    }
  } as unknown as EngineHandle

  return { handle, removed, forced }
}

const tagged = mapImage(rawImage)
const untagged = mapImage({
  ...rawImage,
  Id: 'sha256:dead00000000beef',
  RepoTags: [],
  RepoDigests: []
})
const inUse = mapImage(
  { ...rawImage, Id: 'sha256:c0ffee000000' },
  new Map([['sha256:c0ffee000000', 2]])
)
const known: readonly ImageSummary[] = [tagged, untagged, inUse]

describe('image removal is guarded', () => {
  it('does not touch the engine when a plan is only proposed', () => {
    const guard = new DangerGuard()
    const service = createImageService(guard)
    const { handle, removed } = fakeHandle(async () => {})

    service.proposeRemove(handle, { ids: [tagged.id], force: false }, known)

    expect(removed).toEqual([])
    expect(guard.pendingCount()).toBe(1)
  })

  it('enumerates the selected images as targets', () => {
    const service = createImageService(new DangerGuard())
    const { handle } = fakeHandle(async () => {})

    const plan = service.proposeRemove(
      handle,
      { ids: [tagged.id, untagged.id], force: false },
      known
    )

    expect(plan.targets.map((target) => target.label)).toEqual(['nginx:1.27', 'dead00000000'])
  })

  it('flags only the image that no registry could hand back', () => {
    const service = createImageService(new DangerGuard())
    const { handle } = fakeHandle(async () => {})

    const plan = service.proposeRemove(
      handle,
      { ids: [tagged.id, untagged.id], force: false },
      known
    )

    expect(plan.targets.find((t) => t.id === tagged.id)?.destroysData).toBe(false)
    expect(plan.targets.find((t) => t.id === untagged.id)?.destroysData).toBe(true)
    expect(plan.destroysData).toBe(true)
    expect(plan.summaryKey).toBe('danger.image.removeUnrecoverable')
  })

  it('promises recovery only when every target is recoverable', () => {
    const service = createImageService(new DangerGuard())
    const { handle } = fakeHandle(async () => {})

    const plan = service.proposeRemove(handle, { ids: [tagged.id], force: false }, known)

    expect(plan.summaryKey).toBe('danger.image.remove')
    expect(plan.destroysData).toBe(false)
  })

  it('removes exactly the confirmed images', async () => {
    const guard = new DangerGuard()
    const service = createImageService(guard)
    const { handle, removed, forced } = fakeHandle(async () => {})

    const plan = service.proposeRemove(handle, { ids: [tagged.id], force: false }, known)
    const outcome = await guard.confirm(plan.token)

    expect(removed).toEqual([tagged.id])
    expect(forced).toEqual([false])
    expect(outcome.ok && outcome.value.succeeded).toEqual([tagged.id])
  })

  it('reports a partial batch honestly instead of aborting', async () => {
    const guard = new DangerGuard()
    const service = createImageService(guard)
    const { handle } = fakeHandle(async (id) => {
      if (id === untagged.id) throw Object.assign(new Error('conflict'), { statusCode: 409 })
    })

    const plan = service.proposeRemove(
      handle,
      { ids: [tagged.id, untagged.id], force: false },
      known
    )
    const outcome = await guard.confirm(plan.token)

    expect(outcome.ok).toBe(true)
    if (outcome.ok) {
      expect(outcome.value.succeeded).toEqual([tagged.id])
      expect(outcome.value.failed.map((f) => f.id)).toEqual([untagged.id])
    }
  })

  it('refuses to run the same plan twice', async () => {
    const guard = new DangerGuard()
    const service = createImageService(guard)
    const { handle, removed } = fakeHandle(async () => {})

    const plan = service.proposeRemove(handle, { ids: [tagged.id], force: false }, known)
    await guard.confirm(plan.token)
    const replay = await guard.confirm(plan.token)

    expect(replay.ok).toBe(false)
    expect(removed).toEqual([tagged.id])
  })
})

describe('image prune enumerates before it deletes', () => {
  it('takes only untagged images in the dangling scope', () => {
    const service = createImageService(new DangerGuard())
    const { handle } = fakeHandle(async () => {})

    const plan = service.proposePrune(handle, 'dangling', known)

    expect(plan.targets.map((target) => target.id)).toEqual([untagged.id])
    expect(plan.summaryKey).toBe('danger.image.pruneDangling')
  })

  it('takes every unreferenced image in the unused scope, tagged or not', () => {
    const service = createImageService(new DangerGuard())
    const { handle } = fakeHandle(async () => {})

    const plan = service.proposePrune(handle, 'unused', known)

    // The in-use image is excluded; both unused ones are named individually (§7).
    expect(plan.targets.map((target) => target.id)).toEqual([tagged.id, untagged.id])
    expect(plan.summaryKey).toBe('danger.image.pruneUnused')
  })

  it('reports the bytes it would free', () => {
    const service = createImageService(new DangerGuard())
    const { handle } = fakeHandle(async () => {})

    const plan = service.proposePrune(handle, 'unused', known)

    expect(plan.summaryParams['bytes']).toBe(tagged.sizeBytes + untagged.sizeBytes)
  })

  it('never forces, so an image that gained a container fails loudly', async () => {
    const guard = new DangerGuard()
    const service = createImageService(guard)
    const { handle, forced } = fakeHandle(async () => {})

    const plan = service.proposePrune(handle, 'unused', known)
    await guard.confirm(plan.token)

    expect(forced).toEqual([false, false])
  })

  it('deletes exactly the enumerated targets, not whatever the engine would pick', async () => {
    const guard = new DangerGuard()
    const service = createImageService(guard)
    const { handle, removed } = fakeHandle(async () => {})

    const plan = service.proposePrune(handle, 'dangling', known)
    await guard.confirm(plan.token)

    expect(removed).toEqual([untagged.id])
  })

  it('deletes nothing when a plan is cancelled', async () => {
    const guard = new DangerGuard()
    const service = createImageService(guard)
    const { handle, removed } = fakeHandle(async () => {})

    const plan = service.proposePrune(handle, 'unused', known)
    guard.cancel(plan.token)
    const confirmed = await guard.confirm(plan.token)

    expect(confirmed.ok).toBe(false)
    expect(removed).toEqual([])
  })
})

describe('image list', () => {
  it('derives usage from the engine rather than trusting the image payload', async () => {
    const service = createImageService(new DangerGuard())
    const handle = {
      client: {
        listImages: vi.fn(async () => [rawImage]),
        listContainers: vi.fn(async () => [{ ImageID: rawImage.Id }, { ImageID: rawImage.Id }])
      }
    } as unknown as EngineHandle

    const result = await service.list(handle)

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value[0]?.containerCount).toBe(2)
      expect(result.value[0]?.unused).toBe(false)
    }
  })

  it('returns a typed error instead of throwing when the socket is gone', async () => {
    const service = createImageService(new DangerGuard())
    const handle = {
      client: {
        listImages: async () => {
          throw Object.assign(new Error('connect ENOENT'), { code: 'ENOENT' })
        },
        listContainers: async () => []
      }
    } as unknown as EngineHandle

    const result = await service.list(handle)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.category).toBe('connection')
  })
})

describe('image tag', () => {
  function tagHandle(): {
    handle: EngineHandle
    tagged: { id: string; opts: { repo?: string; tag?: string } }[]
  } {
    const tagged: { id: string; opts: { repo?: string; tag?: string } }[] = []
    const handle = {
      client: {
        getImage: (id: string) => ({
          tag: async (opts: { repo?: string; tag?: string }) => {
            tagged.push({ id, opts })
          }
        })
      }
    } as unknown as EngineHandle
    return { handle, tagged }
  }

  it('tags the image, splitting the reference into repo and tag', async () => {
    const service = createImageService(new DangerGuard())
    const { handle, tagged } = tagHandle()

    const result = await service.tag(handle, { imageId: 'sha256:abc', reference: 'myapp:1.0' })

    expect(result.ok).toBe(true)
    expect(tagged).toEqual([{ id: 'sha256:abc', opts: { repo: 'myapp', tag: '1.0' } }])
  })

  it('defaults a bare repository to :latest', async () => {
    const service = createImageService(new DangerGuard())
    const { handle, tagged } = tagHandle()

    await service.tag(handle, { imageId: 'sha256:abc', reference: 'myapp' })

    expect(tagged).toEqual([{ id: 'sha256:abc', opts: { repo: 'myapp', tag: 'latest' } }])
  })

  it('rejects an unparseable reference without calling the engine', async () => {
    const service = createImageService(new DangerGuard())
    const { handle, tagged } = tagHandle()

    const result = await service.tag(handle, { imageId: 'sha256:abc', reference: 'myapp:' })

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.kind).toBe('invalid-request')
    expect(tagged).toEqual([])
  })

  it('surfaces an engine failure as an error result rather than throwing', async () => {
    const service = createImageService(new DangerGuard())
    const handle = {
      client: {
        getImage: () => ({
          tag: async () => {
            throw Object.assign(new Error('no such image'), { statusCode: 404 })
          }
        })
      }
    } as unknown as EngineHandle

    const result = await service.tag(handle, { imageId: 'ghost', reference: 'myapp:1.0' })
    expect(result.ok).toBe(false)
  })
})

describe('cleanHistoryCommand', () => {
  it('unwraps a metadata (#(nop)) instruction to the instruction itself', () => {
    expect(cleanHistoryCommand('/bin/sh -c #(nop)  CMD ["nginx" "-g" "daemon off;"]')).toBe(
      'CMD ["nginx" "-g" "daemon off;"]'
    )
  })

  it('turns a shell build step into a RUN', () => {
    expect(cleanHistoryCommand('/bin/sh -c apt-get update && apt-get install -y curl')).toBe(
      'RUN apt-get update && apt-get install -y curl'
    )
  })

  it('leaves an already-clean command alone', () => {
    expect(cleanHistoryCommand('COPY dir:abc in /app ')).toBe('COPY dir:abc in /app')
  })
})

describe('mapHistoryLayer', () => {
  it('maps seconds to milliseconds and defaults missing fields', () => {
    expect(mapHistoryLayer({ Created: 1_700_000_000, CreatedBy: '/bin/sh -c true', Size: 42 })).toEqual(
      {
        createdAtMs: 1_700_000_000_000,
        createdBy: 'RUN true',
        sizeBytes: 42,
        comment: ''
      }
    )
    expect(mapHistoryLayer({})).toEqual({
      createdAtMs: 0,
      createdBy: '',
      sizeBytes: 0,
      comment: ''
    })
  })
})

describe('image history', () => {
  it('maps the engine history newest-first through the layer mapper', async () => {
    const handle = {
      client: {
        getImage: () => ({
          history: async () => [
            { Created: 1_700_000_100, CreatedBy: '/bin/sh -c #(nop)  CMD ["run"]', Size: 0 },
            { Created: 1_700_000_000, CreatedBy: '/bin/sh -c apt-get update', Size: 1024 }
          ]
        })
      }
    } as unknown as EngineHandle

    const service = createImageService(new DangerGuard())
    const result = await service.history(handle, 'sha256:abc')

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.map((l) => l.createdBy)).toEqual(['CMD ["run"]', 'RUN apt-get update'])
      expect(result.value.map((l) => l.sizeBytes)).toEqual([0, 1024])
    }
  })

  it('surfaces a failure as an error result rather than throwing', async () => {
    const handle = {
      client: {
        getImage: () => ({
          history: async () => {
            throw Object.assign(new Error('no such image'), { statusCode: 404 })
          }
        })
      }
    } as unknown as EngineHandle

    const service = createImageService(new DangerGuard())
    const result = await service.history(handle, 'ghost')
    expect(result.ok).toBe(false)
  })
})
