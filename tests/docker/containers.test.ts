import { describe, expect, it, vi } from 'vitest'
import {
  createContainerService,
  healthFromStatus,
  mapContainer,
  mapInspect,
  toInspectPorts,
  toComposeRef,
  toState,
  type RawContainer,
  type RawInspect
} from '../../src/main/docker/containers'
import { DangerGuard } from '../../src/main/docker/guard/danger-guard'
import type { EngineHandle } from '../../src/main/docker/connection'
import type { ContainerSummary } from '@shared/types/container'

const rawContainer: RawContainer = {
  Id: 'a1b2c3d4e5f6a7b8c9d0',
  Names: ['/web'],
  Image: 'nginx:1.27',
  ImageID: 'sha256:deadbeef',
  Command: "nginx -g 'daemon off;'",
  Created: 1_750_000_000,
  State: 'running',
  Status: 'Up 2 hours (healthy)',
  Ports: [
    { PrivatePort: 80, PublicPort: 8080, Type: 'tcp', IP: '0.0.0.0' },
    { PrivatePort: 443, Type: 'tcp' }
  ],
  Mounts: [
    {
      Type: 'volume',
      Name: 'web-data',
      Source: '/var/lib/docker/volumes/web-data',
      Destination: '/data',
      RW: true
    }
  ],
  Labels: { 'com.docker.compose.project': 'shop', 'com.docker.compose.service': 'web' },
  NetworkSettings: { Networks: { bridge: {}, shop_default: {} } }
}

describe('toState', () => {
  it('accepts the documented states', () => {
    expect(toState('running')).toBe('running')
    expect(toState('PAUSED')).toBe('paused')
    expect(toState('dead')).toBe('dead')
  })

  it('falls back to exited for anything unrecognised', () => {
    expect(toState('who-knows')).toBe('exited')
    expect(toState(undefined)).toBe('exited')
  })
})

describe('healthFromStatus', () => {
  it('reads health out of the engine status text', () => {
    expect(healthFromStatus('Up 2 hours (healthy)')).toBe('healthy')
    expect(healthFromStatus('Up 5 minutes (unhealthy)')).toBe('unhealthy')
    expect(healthFromStatus('Up 3 seconds (health: starting)')).toBe('starting')
  })

  it('reports none when the image declares no healthcheck', () => {
    expect(healthFromStatus('Up 2 hours')).toBe('none')
    expect(healthFromStatus('Exited (0) 3 minutes ago')).toBe('none')
    expect(healthFromStatus(undefined)).toBe('none')
  })
})

describe('toComposeRef', () => {
  it('resolves a compose project and service', () => {
    expect(
      toComposeRef({ 'com.docker.compose.project': 'shop', 'com.docker.compose.service': 'web' })
    ).toEqual({ project: 'shop', service: 'web' })
  })

  it('is undefined unless both labels are present', () => {
    expect(toComposeRef({ 'com.docker.compose.project': 'shop' })).toBeUndefined()
    expect(toComposeRef({})).toBeUndefined()
    expect(toComposeRef(null)).toBeUndefined()
  })
})

describe('mapContainer', () => {
  it('maps a full list entry', () => {
    const container = mapContainer(rawContainer)

    expect(container.name).toBe('web')
    expect(container.shortId).toBe('a1b2c3d4e5f6')
    expect(container.state).toBe('running')
    expect(container.health).toBe('healthy')
    expect(container.compose).toEqual({ project: 'shop', service: 'web' })
    expect(container.networks).toEqual(['bridge', 'shop_default'])
  })

  it('converts the created timestamp from seconds to milliseconds', () => {
    expect(mapContainer(rawContainer).createdAtMs).toBe(1_750_000_000_000)
  })

  it('maps published and unpublished ports', () => {
    const [published, internal] = mapContainer(rawContainer).ports

    expect(published).toEqual({
      privatePort: 80,
      publicPort: 8080,
      protocol: 'tcp',
      hostIp: '0.0.0.0'
    })
    expect(internal).toEqual({ privatePort: 443, protocol: 'tcp' })
  })

  it('flags containers holding data so the guard can warn accurately', () => {
    expect(mapContainer(rawContainer).hasNamedVolumes).toBe(true)
    expect(mapContainer({ ...rawContainer, Mounts: [] }).hasNamedVolumes).toBe(false)
    expect(
      mapContainer({ ...rawContainer, Mounts: [{ Type: 'tmpfs', Destination: '/tmp' }] })
        .hasNamedVolumes
    ).toBe(false)
  })

  it('strips the leading slash the engine puts on names', () => {
    expect(mapContainer({ ...rawContainer, Names: ['/lonely'] }).name).toBe('lonely')
  })

  it('falls back to a short id when a container has no name', () => {
    expect(mapContainer({ ...rawContainer, Names: [] }).name).toBe('a1b2c3d4e5f6')
  })

  it('survives an almost-empty payload', () => {
    const container = mapContainer({})

    expect(container.state).toBe('exited')
    expect(container.ports).toEqual([])
    expect(container.networks).toEqual([])
    expect(container.compose).toBeUndefined()
  })

  it('drops malformed port entries rather than emitting junk rows', () => {
    expect(mapContainer({ ...rawContainer, Ports: [{ Type: 'tcp' }] }).ports).toEqual([])
  })

  it('collapses the same published port bound on IPv4 and IPv6', () => {
    const ports = mapContainer({
      ...rawContainer,
      Ports: [
        { PrivatePort: 80, PublicPort: 8080, Type: 'tcp', IP: '0.0.0.0' },
        { PrivatePort: 80, PublicPort: 8080, Type: 'tcp', IP: '::' }
      ]
    }).ports

    // One published port, reported twice by the engine, is one port to the operator.
    expect(ports).toHaveLength(1)
    expect(ports[0]?.hostIp).toBe('0.0.0.0')
  })

  it('keeps ports that differ in protocol or target', () => {
    const ports = mapContainer({
      ...rawContainer,
      Ports: [
        { PrivatePort: 53, PublicPort: 53, Type: 'tcp' },
        { PrivatePort: 53, PublicPort: 53, Type: 'udp' },
        { PrivatePort: 53, Type: 'tcp' }
      ]
    }).ports

    expect(ports).toHaveLength(3)
  })
})

describe('toInspectPorts', () => {
  it('maps a published port with its host binding', () => {
    expect(toInspectPorts({ '80/tcp': [{ HostIp: '0.0.0.0', HostPort: '8080' }] })).toEqual([
      { privatePort: 80, protocol: 'tcp', publicPort: 8080, hostIp: '0.0.0.0' }
    ])
  })

  it('keeps a port that is exposed but not published', () => {
    // null bindings still say what the image opens, which is worth showing.
    expect(toInspectPorts({ '5432/tcp': null })).toEqual([{ privatePort: 5432, protocol: 'tcp' }])
  })

  it('reads the protocol from the key', () => {
    expect(toInspectPorts({ '53/udp': null })).toEqual([{ privatePort: 53, protocol: 'udp' }])
  })

  it('collapses a dual-stack binding into one mapping', () => {
    const ports = toInspectPorts({
      '80/tcp': [
        { HostIp: '0.0.0.0', HostPort: '8080' },
        { HostIp: '::', HostPort: '8080' }
      ]
    })

    expect(ports).toHaveLength(1)
  })

  it('survives a malformed key rather than emitting a junk row', () => {
    expect(toInspectPorts({ 'not-a-port': null })).toEqual([])
  })

  it('handles a container with no ports at all', () => {
    expect(toInspectPorts(undefined)).toEqual([])
    expect(toInspectPorts(null)).toEqual([])
  })
})

describe('mapInspect', () => {
  const rawInspect: RawInspect = {
    Id: 'a1b2c3d4e5f6a7b8c9d0',
    Name: '/web',
    Created: '2026-06-01T10:00:00.000000000Z',
    Platform: 'linux',
    RestartCount: 2,
    Image: 'sha256:deadbeef',
    Config: {
      Image: 'nginx:1.27',
      Cmd: ['nginx', '-g', 'daemon off;'],
      Env: ['PATH=/usr/bin', 'DB_PASSWORD=hunter2', 'BARE_FLAG'],
      Labels: { 'com.docker.compose.project': 'shop', 'com.docker.compose.service': 'web' }
    },
    State: {
      Status: 'running',
      ExitCode: 0,
      OOMKilled: false,
      StartedAt: '2026-06-01T10:00:05.000000000Z',
      FinishedAt: '0001-01-01T00:00:00Z',
      Health: { Status: 'healthy' }
    },
    Mounts: [
      { Type: 'bind', Source: '/srv/site', Destination: '/usr/share/nginx/html', RW: false }
    ],
    NetworkSettings: { Networks: { shop_default: {} } }
  }

  it('maps inspect detail', () => {
    const detail = mapInspect(rawInspect)

    expect(detail.name).toBe('web')
    expect(detail.restartCount).toBe(2)
    expect(detail.health).toBe('healthy')
    expect(detail.command).toBe('nginx -g daemon off;')
    expect(detail.startedAtMs).toBeGreaterThan(0)
  })

  // §8: env values routinely hold secrets and must never leave the main process.
  it('exposes environment variable names but never their values', () => {
    const detail = mapInspect(rawInspect)

    expect(detail.envNames).toEqual(['PATH', 'DB_PASSWORD', 'BARE_FLAG'])
    expect(JSON.stringify(detail)).not.toContain('hunter2')
  })

  it('treats the engine zero timestamp as never rather than year one', () => {
    expect(mapInspect(rawInspect).finishedAtMs).toBeUndefined()
  })

  it('marks a read-only bind mount as read-only', () => {
    expect(mapInspect(rawInspect).mounts[0]?.readOnly).toBe(true)
  })
})

/* ------------------------------------------------------------------ guard wiring */

function handleWith(container: Partial<Record<string, unknown>>): EngineHandle {
  return {
    client: { getContainer: () => container } as unknown as EngineHandle['client'],
    context: {
      id: 'default',
      name: 'Local',
      transport: { kind: 'unix', socketPath: '/var/run/docker.sock' },
      isLocal: true,
      isRootless: false
    }
  }
}

const web = mapContainer(rawContainer)
const db = mapContainer({ ...rawContainer, Id: 'ffff0000ffff', Names: ['/db'], Mounts: [] })
const known: ContainerSummary[] = [web, db]

describe('container removal routes through the guard', () => {
  it('does not touch the engine when a removal is only proposed', async () => {
    const remove = vi.fn()
    const guard = new DangerGuard()
    const service = createContainerService(guard)

    service.proposeRemove(
      handleWith({ remove }),
      { ids: [web.id], force: false, removeVolumes: false },
      known
    )

    await Promise.resolve()
    expect(remove).not.toHaveBeenCalled()
  })

  it('removes only after the plan is confirmed', async () => {
    const remove = vi.fn(async () => undefined)
    const guard = new DangerGuard()
    const service = createContainerService(guard)

    const plan = service.proposeRemove(
      handleWith({ remove }),
      { ids: [web.id], force: true, removeVolumes: false },
      known
    )
    expect(remove).not.toHaveBeenCalled()

    await guard.confirm(plan.token)
    expect(remove).toHaveBeenCalledWith({ force: true, v: false })
  })

  it('enumerates the selected containers by name', () => {
    const guard = new DangerGuard()
    const service = createContainerService(guard)

    const plan = service.proposeRemove(
      handleWith({ remove: vi.fn() }),
      { ids: known.map((c) => c.id), force: false, removeVolumes: false },
      known
    )

    expect(plan.targets.map((t) => t.label)).toEqual(['web', 'db'])
  })

  it('only claims data loss when volumes are actually being removed', () => {
    const guard = new DangerGuard()
    const service = createContainerService(guard)
    const handle = handleWith({ remove: vi.fn() })
    const ids = known.map((c) => c.id)

    const withoutVolumes = service.proposeRemove(
      handle,
      { ids, force: false, removeVolumes: false },
      known
    )
    expect(withoutVolumes.destroysData).toBe(false)
    expect(withoutVolumes.summaryKey).toBe('danger.container.remove')

    const withVolumes = service.proposeRemove(
      handle,
      { ids, force: false, removeVolumes: true },
      known
    )
    expect(withVolumes.destroysData).toBe(true)
    expect(withVolumes.summaryKey).toBe('danger.container.removeWithVolumes')
    // Only the container that actually holds a volume is flagged.
    expect(withVolumes.targets.filter((t) => t.destroysData).map((t) => t.label)).toEqual(['web'])
  })

  it('reports a partial batch honestly instead of failing the whole thing', async () => {
    const guard = new DangerGuard()
    const service = createContainerService(guard)
    let call = 0
    const remove = vi.fn(async () => {
      call += 1
      if (call === 2) throw Object.assign(new Error('conflict'), { statusCode: 409 })
    })

    const plan = service.proposeRemove(
      handleWith({ remove }),
      { ids: known.map((c) => c.id), force: false, removeVolumes: false },
      known
    )
    const result = await guard.confirm(plan.token)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.succeeded).toEqual([web.id])
    expect(result.value.failed).toEqual([{ id: db.id, messageKey: 'errors.docker.conflict' }])
  })

  it('does not claim a kill destroys stored data', () => {
    const guard = new DangerGuard()
    const service = createContainerService(guard)

    const plan = service.proposeKill(handleWith({ kill: vi.fn() }), { ids: [web.id] }, known)

    expect(plan.kind).toBe('container.kill')
    expect(plan.destroysData).toBe(false)
    expect(plan.targets).toHaveLength(1)
  })

  it('kills only after confirmation', async () => {
    const kill = vi.fn(async () => undefined)
    const guard = new DangerGuard()
    const service = createContainerService(guard)

    const plan = service.proposeKill(handleWith({ kill }), { ids: [web.id] }, known)
    expect(kill).not.toHaveBeenCalled()

    await guard.confirm(plan.token)
    expect(kill).toHaveBeenCalledTimes(1)
  })
})

function fakeHandle(failOn?: string): {
  handle: EngineHandle
  removed: string[]
  options: { force: boolean; v: boolean }[]
} {
  const removed: string[] = []
  const options: { force: boolean; v: boolean }[] = []

  const handle = {
    client: {
      getContainer: (id: string) => ({
        remove: async (opts: { force: boolean; v: boolean }) => {
          if (id === failOn) throw Object.assign(new Error('conflict'), { statusCode: 409 })
          removed.push(id)
          options.push(opts)
        }
      })
    }
  } as unknown as EngineHandle

  return { handle, removed, options }
}

describe('container prune', () => {
  const stopped = mapContainer({
    ...rawContainer,
    Id: 'stopped1',
    Names: ['/stopped-one'],
    State: 'exited'
  })
  const created = mapContainer({
    ...rawContainer,
    Id: 'created1',
    Names: ['/created-one'],
    State: 'created'
  })
  const dead = mapContainer({ ...rawContainer, Id: 'dead1', Names: ['/dead-one'], State: 'dead' })
  const running = mapContainer({
    ...rawContainer,
    Id: 'running1',
    Names: ['/running-one'],
    State: 'running'
  })
  const paused = mapContainer({
    ...rawContainer,
    Id: 'paused1',
    Names: ['/paused-one'],
    State: 'paused'
  })
  const restarting = mapContainer({
    ...rawContainer,
    Id: 'restarting1',
    Names: ['/restarting-one'],
    State: 'restarting'
  })

  const known = [stopped, created, dead, running, paused, restarting]

  it('enumerates only containers that are genuinely stopped', () => {
    const service = createContainerService(new DangerGuard())
    const { handle } = fakeHandle()

    const plan = service.proposePrune(handle, known)

    // A paused container still holds a process and a restarting one is mid-recovery;
    // sweeping either as "not running" would kill work nobody offered up.
    expect(plan.targets.map((target) => target.id)).toEqual(['stopped1', 'created1', 'dead1'])
  })

  it('does not claim to destroy data, because volumes are kept', () => {
    const service = createContainerService(new DangerGuard())
    const { handle } = fakeHandle()

    expect(service.proposePrune(handle, known).destroysData).toBe(false)
  })

  it('touches nothing until the plan is confirmed', () => {
    const guard = new DangerGuard()
    const service = createContainerService(guard)
    const { handle, removed } = fakeHandle()

    service.proposePrune(handle, known)

    expect(removed).toEqual([])
    expect(guard.pendingCount()).toBe(1)
  })

  it('removes exactly the enumerated containers, unforced and without volumes', async () => {
    const guard = new DangerGuard()
    const service = createContainerService(guard)
    const { handle, removed, options } = fakeHandle()

    const plan = service.proposePrune(handle, known)
    await guard.confirm(plan.token)

    expect(removed).toEqual(['stopped1', 'created1', 'dead1'])
    // A container that started again in the meantime must fail loudly rather than be
    // torn out, and a sweep is not permission to delete anyone's data (§7).
    expect(options.every((option) => option.force === false && option.v === false)).toBe(true)
  })

  it('reports a refusal instead of abandoning the sweep', async () => {
    const guard = new DangerGuard()
    const service = createContainerService(guard)
    const { handle } = fakeHandle('created1')

    const plan = service.proposePrune(handle, known)
    const outcome = await guard.confirm(plan.token)

    expect(outcome.ok).toBe(true)
    if (outcome.ok) {
      expect(outcome.value.succeeded).toEqual(['stopped1', 'dead1'])
      expect(outcome.value.failed.map((f) => f.id)).toEqual(['created1'])
    }
  })

  it('plans nothing when everything is running', () => {
    const service = createContainerService(new DangerGuard())
    const { handle } = fakeHandle()

    expect(service.proposePrune(handle, [running, paused]).targets).toEqual([])
  })
})

describe('container rename', () => {
  it('renames through the engine with the requested name', async () => {
    const rename = vi.fn(async () => undefined)
    const service = createContainerService(new DangerGuard())

    const result = await service.act(handleWith({ rename }), {
      kind: 'rename',
      id: web.id,
      name: 'new-name'
    })

    expect(result.ok).toBe(true)
    expect(rename).toHaveBeenCalledWith({ name: 'new-name' })
  })

  it('surfaces an engine conflict as an error result rather than throwing', async () => {
    const rename = vi.fn(async () => {
      throw Object.assign(new Error('name already in use'), { statusCode: 409 })
    })
    const service = createContainerService(new DangerGuard())

    const result = await service.act(handleWith({ rename }), {
      kind: 'rename',
      id: web.id,
      name: 'taken'
    })

    expect(result.ok).toBe(false)
  })
})
