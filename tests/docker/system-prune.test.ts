import { describe, expect, it } from 'vitest'
import { collectPrunable, proposeSystemPrune } from '../../src/main/docker/system-prune'
import { mapContainer } from '../../src/main/docker/containers'
import { mapImage } from '../../src/main/docker/images'
import { mapNetwork } from '../../src/main/docker/networks'
import { DangerGuard } from '../../src/main/docker/guard/danger-guard'
import type { EngineHandle } from '../../src/main/docker/connection'

/**
 * The global sweep (§7, §11).
 *
 * This is the most dangerous button in the app, so what these tests pin is mostly what it
 * refuses to touch. The composition matters too: it must reach the same verdicts as the
 * per-resource prunes, because a container too risky to sweep from one page cannot be fair
 * game from another.
 */

const container = (id: string, state: string): ReturnType<typeof mapContainer> =>
  mapContainer({ Id: id, Names: [`/${id}`], Image: 'nginx', State: state })

const image = (id: string, tags: string[] | null, size = 100): ReturnType<typeof mapImage> =>
  mapImage({ Id: id, RepoTags: tags, RepoDigests: [], Size: size })

const network = (
  id: string,
  name: string,
  attached: string[] = []
): ReturnType<typeof mapNetwork> => mapNetwork({ Id: id, Name: name }, new Map([[name, attached]]))

const input = {
  containers: [
    container('stopped', 'exited'),
    container('created', 'created'),
    container('running', 'running'),
    container('paused', 'paused')
  ],
  images: [image('sha256:dangling', null), image('sha256:tagged', ['nginx:1.27'])],
  networks: [
    network('n-idle', 'idle_default'),
    network('n-busy', 'busy_default', ['running']),
    network('n-bridge', 'bridge')
  ]
}

function fakeHandle(): { handle: EngineHandle; order: string[] } {
  const order: string[] = []
  const handle = {
    client: {
      getContainer: (id: string) => ({ remove: async () => void order.push(`container:${id}`) }),
      getNetwork: (id: string) => ({ remove: async () => void order.push(`network:${id}`) }),
      getImage: (id: string) => ({ remove: async () => void order.push(`image:${id}`) })
    }
  } as unknown as EngineHandle
  return { handle, order }
}

describe('collectPrunable', () => {
  it('agrees with the per-resource rules about what is eligible', () => {
    const { containers, images, networks } = collectPrunable(input)

    expect(containers.map((c) => c.name)).toEqual(['stopped', 'created'])
    expect(images.map((i) => i.id)).toEqual(['sha256:dangling'])
    expect(networks.map((n) => n.name)).toEqual(['idle_default'])
  })

  it('never counts a running or paused container', () => {
    const { containers } = collectPrunable(input)

    expect(containers.some((c) => c.state === 'running' || c.state === 'paused')).toBe(false)
  })

  it('never counts a tagged image, however unused', () => {
    // An image pulled on purpose is not rubbish just because nothing runs it right now.
    const { images } = collectPrunable(input)

    expect(images.some((i) => i.tags.length > 0)).toBe(false)
  })

  it('never counts a built-in or attached network', () => {
    const { networks } = collectPrunable(input)

    expect(networks.some((n) => n.predefined || n.inUse)).toBe(false)
  })

  it('estimates only what it can actually measure', () => {
    // Container layers and networks are unmeasured here, so the figure understates rather
    // than overstating what a delete button will free.
    expect(collectPrunable(input).bytes).toBe(100)
  })
})

describe('proposeSystemPrune', () => {
  it('touches nothing until the plan is confirmed', () => {
    const guard = new DangerGuard()
    const { handle, order } = fakeHandle()

    proposeSystemPrune(guard, handle, input)

    expect(order).toEqual([])
    expect(guard.pendingCount()).toBe(1)
  })

  it('enumerates every target across all three resources', () => {
    const plan = proposeSystemPrune(new DangerGuard(), fakeHandle().handle, input)

    expect(plan.targets).toHaveLength(4)
    expect(plan.summaryParams).toMatchObject({ containers: 2, images: 1, networks: 1 })
  })

  it('does not claim to destroy data, because volumes are never in it', () => {
    const plan = proposeSystemPrune(new DangerGuard(), fakeHandle().handle, input)

    expect(plan.destroysData).toBe(false)
  })

  it('removes containers before networks and images', async () => {
    const guard = new DangerGuard()
    const { handle, order } = fakeHandle()

    const plan = proposeSystemPrune(guard, handle, input)
    await guard.confirm(plan.token)

    // A network with live endpoints cannot go, and an image a container references cannot
    // go, so the order is not incidental.
    expect(order).toEqual([
      'container:stopped',
      'container:created',
      'network:n-idle',
      'image:sha256:dangling'
    ])
  })

  it('removes exactly what it listed, without cascading', async () => {
    const guard = new DangerGuard()
    const { handle, order } = fakeHandle()

    const plan = proposeSystemPrune(guard, handle, input)
    const listed = new Set(plan.targets.map((t) => t.id))
    await guard.confirm(plan.token)

    // Removing the stopped containers frees more images, but a sweep that grows between
    // the confirmation and the execution is exactly what §7 forbids.
    for (const entry of order) {
      const id = entry.startsWith('network:') ? entry : entry.slice(entry.indexOf(':') + 1)
      expect(listed.has(id)).toBe(true)
    }
    expect(order).toHaveLength(plan.targets.length)
  })

  it('plans nothing on a clean engine', () => {
    const plan = proposeSystemPrune(new DangerGuard(), fakeHandle().handle, {
      containers: [container('running', 'running')],
      images: [image('sha256:tagged', ['nginx:1.27'])],
      networks: [network('n-bridge', 'bridge')]
    })

    expect(plan.targets).toEqual([])
  })
})
