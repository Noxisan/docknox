import { describe, expect, it } from 'vitest'
import { createComposeService, groupProjects } from '../../src/main/docker/compose'
import { mapContainer, type RawContainer } from '../../src/main/docker/containers'
import { mapNetwork } from '../../src/main/docker/networks'
import { mapVolume } from '../../src/main/docker/volumes'
import { DangerGuard } from '../../src/main/docker/guard/danger-guard'
import type { EngineHandle } from '../../src/main/docker/connection'
import type { ComposeProject } from '../../src/shared/types/compose'

/**
 * Compose service (§1, §6, §7).
 *
 * docknox reconstructs projects from labels rather than from compose files, so what these
 * tests pin is the reconstruction — which containers belong together, what a `down` would
 * take with them, and that the volumes are the only part marked as data loss.
 */

function rawContainer(
  project: string,
  service: string,
  overrides: Partial<RawContainer> = {}
): RawContainer {
  return {
    Id: `${project}-${service}`,
    Names: [`/${project}-${service}-1`],
    Image: `${service}:1`,
    State: 'running',
    Created: 1_750_000_000,
    Labels: {
      'com.docker.compose.project': project,
      'com.docker.compose.service': service
    },
    ...overrides
  }
}

const containers = [
  rawContainer('shop', 'web'),
  rawContainer('shop', 'db', { State: 'exited', Created: 1_740_000_000 }),
  rawContainer('blog', 'wordpress'),
  // No compose labels at all: a hand-started container is not part of any project.
  { Id: 'loose', Names: ['/loose'], Image: 'alpine', State: 'running' }
].map(mapContainer)

const networks = [
  mapNetwork({ Id: 'n1', Name: 'shop_default', Labels: { 'com.docker.compose.project': 'shop' } }),
  mapNetwork({ Id: 'n2', Name: 'bridge' })
]

const volumes = [
  mapVolume(
    { Name: 'shop_db_data', Labels: { 'com.docker.compose.project': 'shop' } },
    new Map([['shop_db_data', ['shop-db-1']]])
  ),
  mapVolume({ Name: 'unrelated' })
]

describe('groupProjects', () => {
  const projects = groupProjects(containers, networks, volumes)

  it('finds one project per compose label', () => {
    expect(projects.map((project) => project.name)).toEqual(['blog', 'shop'])
  })

  it('leaves containers without compose labels out entirely', () => {
    expect(projects.flatMap((p) => p.services).map((s) => s.containerName)).not.toContain('loose')
  })

  it('counts running services against the total', () => {
    const shop = projects.find((project) => project.name === 'shop')

    expect(shop?.total).toBe(2)
    expect(shop?.running).toBe(1)
  })

  it('sorts services by name so the list does not reshuffle between reads', () => {
    expect(projects.find((p) => p.name === 'shop')?.services.map((s) => s.name)).toEqual([
      'db',
      'web'
    ])
  })

  it('dates a project by its oldest container', () => {
    const shop = projects.find((project) => project.name === 'shop')

    expect(shop?.createdAtMs).toBe(1_740_000_000_000)
  })

  it('attaches the project networks and volumes, and nothing else', () => {
    const shop = projects.find((project) => project.name === 'shop')

    expect(shop?.networks).toEqual(['shop_default'])
    expect(shop?.volumes).toEqual([{ name: 'shop_db_data', inUse: true }])
  })

  it('gives a project without networks or volumes empty lists rather than undefined', () => {
    const blog = projects.find((project) => project.name === 'blog')

    expect(blog?.networks).toEqual([])
    expect(blog?.volumes).toEqual([])
  })
})

/* ------------------------------------------------------------------- lifecycle */

interface Recorder {
  handle: EngineHandle
  started: string[]
  stopped: string[]
  restarted: string[]
  removed: string[]
  networksRemoved: string[]
  volumesRemoved: string[]
}

function fakeHandle(): Recorder {
  const started: string[] = []
  const stopped: string[] = []
  const restarted: string[] = []
  const removed: string[] = []
  const networksRemoved: string[] = []
  const volumesRemoved: string[] = []

  const handle = {
    client: {
      listContainers: async () => [
        rawContainer('shop', 'web'),
        rawContainer('shop', 'db', { State: 'exited' })
      ],
      listNetworks: async () => [
        { Id: 'n1', Name: 'shop_default', Labels: { 'com.docker.compose.project': 'shop' } }
      ],
      listVolumes: async () => ({
        Volumes: [{ Name: 'shop_db_data', Labels: { 'com.docker.compose.project': 'shop' } }]
      }),
      getContainer: (id: string) => ({
        start: async () => {
          started.push(id)
        },
        stop: async () => {
          stopped.push(id)
        },
        restart: async () => {
          restarted.push(id)
        },
        remove: async () => {
          removed.push(id)
        }
      }),
      getNetwork: (name: string) => ({
        remove: async () => {
          networksRemoved.push(name)
        }
      }),
      getVolume: (name: string) => ({
        remove: async () => {
          volumesRemoved.push(name)
        }
      })
    }
  } as unknown as EngineHandle

  return { handle, started, stopped, restarted, removed, networksRemoved, volumesRemoved }
}

describe('project lifecycle', () => {
  it('starts only the services that are not already running', async () => {
    const recorder = fakeHandle()
    const service = createComposeService(new DangerGuard())

    await service.act(recorder.handle, { kind: 'start', project: 'shop' })

    // Asking a running service to start is a no-op, not an error.
    expect(recorder.started).toEqual(['shop-db'])
  })

  it('stops only what is running', async () => {
    const recorder = fakeHandle()
    const service = createComposeService(new DangerGuard())

    await service.act(recorder.handle, { kind: 'stop', project: 'shop' })

    expect(recorder.stopped).toEqual(['shop-web'])
  })

  it('restarts every service regardless of state', async () => {
    const recorder = fakeHandle()
    const service = createComposeService(new DangerGuard())

    await service.act(recorder.handle, { kind: 'restart', project: 'shop' })

    expect(recorder.restarted).toEqual(['shop-db', 'shop-web'])
  })

  it('reports a project that does not exist rather than doing nothing quietly', async () => {
    const recorder = fakeHandle()
    const service = createComposeService(new DangerGuard())

    const result = await service.act(recorder.handle, { kind: 'start', project: 'ghost' })

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.kind).toBe('not-found')
  })
})

/* ------------------------------------------------------------------ guarded down */

const known: readonly ComposeProject[] = groupProjects(containers, networks, volumes)

describe('compose down is guarded', () => {
  it('does not touch the engine when a plan is only proposed', () => {
    const guard = new DangerGuard()
    const service = createComposeService(guard)
    const recorder = fakeHandle()

    service.proposeDown(recorder.handle, { project: 'shop', removeVolumes: false }, known)

    expect(recorder.removed).toEqual([])
    expect(guard.pendingCount()).toBe(1)
  })

  it('enumerates the containers and network it would remove', () => {
    const service = createComposeService(new DangerGuard())
    const recorder = fakeHandle()

    const plan = service.proposeDown(
      recorder.handle,
      { project: 'shop', removeVolumes: false },
      known
    )

    expect(plan.targets.map((target) => target.label)).toEqual([
      'shop-db-1',
      'shop-web-1',
      'shop_default'
    ])
  })

  it('keeps volumes out of the plan unless they were asked for', () => {
    const service = createComposeService(new DangerGuard())
    const recorder = fakeHandle()

    const plan = service.proposeDown(
      recorder.handle,
      { project: 'shop', removeVolumes: false },
      known
    )

    // Without volumes nothing is lost that a re-up cannot rebuild.
    expect(plan.destroysData).toBe(false)
    expect(plan.summaryKey).toBe('danger.compose.down')
  })

  it('marks only the volumes as destroying data when they are included', () => {
    const service = createComposeService(new DangerGuard())
    const recorder = fakeHandle()

    const plan = service.proposeDown(
      recorder.handle,
      { project: 'shop', removeVolumes: true },
      known
    )

    expect(plan.summaryKey).toBe('danger.compose.downWithVolumes')
    expect(plan.destroysData).toBe(true)
    expect(plan.targets.filter((target) => target.destroysData).map((t) => t.label)).toEqual([
      'shop_db_data'
    ])
  })

  it('removes containers before the network they are attached to', async () => {
    const guard = new DangerGuard()
    const service = createComposeService(guard)
    const recorder = fakeHandle()

    const plan = service.proposeDown(
      recorder.handle,
      { project: 'shop', removeVolumes: true },
      known
    )
    await guard.confirm(plan.token)

    // A network with live endpoints cannot be removed, so the order is not incidental.
    expect(recorder.removed).toEqual(['shop-db', 'shop-web'])
    expect(recorder.networksRemoved).toEqual(['shop_default'])
    expect(recorder.volumesRemoved).toEqual(['shop_db_data'])
  })

  it('leaves volumes alone when they were not confirmed', async () => {
    const guard = new DangerGuard()
    const service = createComposeService(guard)
    const recorder = fakeHandle()

    const plan = service.proposeDown(
      recorder.handle,
      { project: 'shop', removeVolumes: false },
      known
    )
    await guard.confirm(plan.token)

    expect(recorder.volumesRemoved).toEqual([])
  })

  it('removes nothing when the plan is cancelled', async () => {
    const guard = new DangerGuard()
    const service = createComposeService(guard)
    const recorder = fakeHandle()

    const plan = service.proposeDown(
      recorder.handle,
      { project: 'shop', removeVolumes: true },
      known
    )
    guard.cancel(plan.token)

    expect((await guard.confirm(plan.token)).ok).toBe(false)
    expect(recorder.removed).toEqual([])
    expect(recorder.volumesRemoved).toEqual([])
  })
})
