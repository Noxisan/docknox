import { describe, expect, it, vi } from 'vitest'
import {
  createPullTracker,
  createStackService,
  orderServices,
  toCreateOptions
} from '../../src/main/docker/stacks'
import { containerName, networkName, volumeName } from '../../src/shared/stack-naming'
import type { EngineHandle } from '../../src/main/docker/connection'
import type { StackService } from '../../src/shared/types/stack'

/**
 * Stack builder (§6, §7, §11).
 *
 * The wizard shows the user a list of names and promises those exact containers. These
 * tests hold the builder to that promise, and to creating nothing else.
 */

function service(overrides: Partial<StackService> = {}): StackService {
  return {
    id: 'web',
    image: 'httpd',
    tag: '2.4',
    ports: [{ containerPort: 80, hostPort: 8080, protocol: 'tcp' }],
    env: [{ key: 'TZ', value: 'Europe/Berlin' }],
    volumes: [{ name: 'htdocs', containerPath: '/usr/local/apache2/htdocs' }],
    dependsOn: [],
    restart: 'unless-stopped',
    source: 'catalogue',
    ...overrides
  }
}

describe('orderServices', () => {
  it('puts a dependency before the service that needs it', () => {
    const db = service({ id: 'mysql' })
    const admin = service({ id: 'phpmyadmin', dependsOn: ['mysql'] })

    const ordered = orderServices([admin, db])

    expect(ordered.ok).toBe(true)
    if (ordered.ok) expect(ordered.value.map((s) => s.id)).toEqual(['mysql', 'phpmyadmin'])
  })

  it('handles a chain of dependencies', () => {
    const ordered = orderServices([
      service({ id: 'c', dependsOn: ['b'] }),
      service({ id: 'b', dependsOn: ['a'] }),
      service({ id: 'a' })
    ])

    expect(ordered.ok && ordered.value.map((s) => s.id)).toEqual(['a', 'b', 'c'])
  })

  it('ignores a dependency that lives outside the stack', () => {
    // Pointing at something the user runs elsewhere is legitimate, not an error.
    const ordered = orderServices([service({ id: 'web', dependsOn: ['some-external-db'] })])

    expect(ordered.ok).toBe(true)
  })

  it('refuses a cycle rather than guessing an order', () => {
    const ordered = orderServices([
      service({ id: 'a', dependsOn: ['b'] }),
      service({ id: 'b', dependsOn: ['a'] })
    ])

    expect(ordered.ok).toBe(false)
    if (!ordered.ok) expect(ordered.error.messageKey).toBe('errors.stack.dependencyCycle')
  })
})

describe('toCreateOptions', () => {
  const options = toCreateOptions('shop', service(), networkName('shop'))

  it('names the container the way the wizard showed it', () => {
    expect(options['name']).toBe(containerName('shop', 'web'))
  })

  it('labels the stack as a compose project so it groups in the list', () => {
    expect(options['Labels']).toEqual({
      'com.docker.compose.project': 'shop',
      'com.docker.compose.service': 'web',
      'dev.docknox.created-by': 'wizard'
    })
  })

  it('publishes the port the user chose', () => {
    const host = options['HostConfig'] as { PortBindings: Record<string, { HostPort: string }[]> }

    expect(options['ExposedPorts']).toEqual({ '80/tcp': {} })
    expect(host.PortBindings).toEqual({ '80/tcp': [{ HostPort: '8080' }] })
  })

  it('exposes but does not publish a port with no host binding', () => {
    const internal = toCreateOptions(
      'shop',
      service({ ports: [{ containerPort: 3306, protocol: 'tcp' }] }),
      'shop_default'
    )
    const host = internal['HostConfig'] as { PortBindings: Record<string, unknown> }

    expect(internal['ExposedPorts']).toEqual({ '3306/tcp': {} })
    expect(host.PortBindings).toEqual({})
  })

  it('prefixes volumes with the project so two stacks cannot share data', () => {
    const host = options['HostConfig'] as { Binds: string[] }

    expect(host.Binds).toEqual([`${volumeName('shop', 'web', 'htdocs')}:/usr/local/apache2/htdocs`])
  })

  it('passes environment through as the engine expects it', () => {
    expect(options['Env']).toEqual(['TZ=Europe/Berlin'])
  })

  it('bounds restart attempts for on-failure', () => {
    const failing = toCreateOptions('shop', service({ restart: 'on-failure' }), 'shop_default')
    const host = failing['HostConfig'] as { RestartPolicy: unknown }

    expect(host.RestartPolicy).toEqual({ Name: 'on-failure', MaximumRetryCount: 3 })
  })

  it('aliases the container by service id inside the network', () => {
    const networking = options['NetworkingConfig'] as {
      EndpointsConfig: Record<string, { Aliases: string[] }>
    }

    expect(networking.EndpointsConfig['shop_default']?.Aliases).toEqual(['web'])
  })
})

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

/* ------------------------------------------------------------------- building */

interface Recorder {
  handle: EngineHandle
  created: string[]
  started: string[]
  networksCreated: string[]
  pulled: string[]
}

function fakeHandle(options: { existingImages?: string[]; failOn?: string } = {}): Recorder {
  const created: string[] = []
  const started: string[] = []
  const networksCreated: string[] = []
  const pulled: string[] = []
  const existing = new Set(options.existingImages ?? [])

  const handle = {
    client: {
      listNetworks: async () => [],
      createNetwork: async ({ Name }: { Name: string }) => {
        networksCreated.push(Name)
      },
      getImage: (reference: string) => ({
        inspect: async () => {
          if (!existing.has(reference)) throw new Error('no such image')
          return {}
        }
      }),
      pull: async (reference: string) => {
        pulled.push(reference)
        return {}
      },
      modem: {
        followProgress: (
          _stream: unknown,
          done: (error: Error | null) => void,
          _onFrame: (frame: unknown) => void
        ) => {
          done(null)
        }
      },
      createContainer: async (payload: { name: string }) => {
        if (options.failOn === payload.name) {
          throw Object.assign(new Error('port is already allocated'), { statusCode: 409 })
        }
        created.push(payload.name)
        return {
          start: async () => {
            started.push(payload.name)
          }
        }
      }
    }
  } as unknown as EngineHandle

  return { handle, created, started, networksCreated, pulled }
}

describe('stack creation', () => {
  const blueprint = {
    name: 'shop',
    services: [
      service({ id: 'phpmyadmin', dependsOn: ['mysql'], ports: [], volumes: [] }),
      service({ id: 'mysql', image: 'mysql', tag: '8.4', ports: [], volumes: [] })
    ]
  }

  it('creates and starts every service in dependency order', async () => {
    const recorder = fakeHandle({ existingImages: ['mysql:8.4', 'httpd:2.4'] })
    const result = await createStackService().create(recorder.handle, blueprint, () => {})

    expect(result.ok).toBe(true)
    expect(recorder.created).toEqual([
      containerName('shop', 'mysql'),
      containerName('shop', 'phpmyadmin')
    ])
    expect(recorder.started).toEqual(recorder.created)
  })

  it('creates the project network before any container', async () => {
    const recorder = fakeHandle({ existingImages: ['mysql:8.4', 'httpd:2.4'] })
    await createStackService().create(recorder.handle, blueprint, () => {})

    expect(recorder.networksCreated).toEqual([networkName('shop')])
  })

  it('does not pull an image the engine already has', async () => {
    const recorder = fakeHandle({ existingImages: ['mysql:8.4', 'httpd:2.4'] })
    await createStackService().create(recorder.handle, blueprint, () => {})

    // Reaching the network for bytes already on disk is unasked-for work (§7).
    expect(recorder.pulled).toEqual([])
  })

  it('pulls only what is missing', async () => {
    const recorder = fakeHandle({ existingImages: ['mysql:8.4'] })
    await createStackService().create(recorder.handle, blueprint, () => {})

    expect(recorder.pulled).toEqual(['httpd:2.4'])
  })

  it('reports each phase as it happens', async () => {
    const recorder = fakeHandle({ existingImages: ['mysql:8.4', 'httpd:2.4'] })
    const phases: string[] = []

    await createStackService().create(recorder.handle, blueprint, (progress) => {
      phases.push(progress.phase)
    })

    expect(phases[0]).toBe('network')
    expect(phases).toContain('creating')
    expect(phases).toContain('starting')
    expect(phases.at(-1)).toBe('done')
  })

  it('stops at the first failure and leaves what it already made', async () => {
    const recorder = fakeHandle({
      existingImages: ['mysql:8.4', 'httpd:2.4'],
      failOn: containerName('shop', 'phpmyadmin')
    })
    const progress = vi.fn()

    const result = await createStackService().create(recorder.handle, blueprint, progress)

    expect(result.ok).toBe(false)
    // The database was created and stays: removing it would be a destructive call the
    // user never confirmed (§7).
    expect(recorder.created).toEqual([containerName('shop', 'mysql')])
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ phase: 'failed' }))
  })

  it('refuses a cyclic blueprint before touching the engine', async () => {
    const recorder = fakeHandle()

    const result = await createStackService().create(
      recorder.handle,
      {
        name: 'shop',
        services: [service({ id: 'a', dependsOn: ['b'] }), service({ id: 'b', dependsOn: ['a'] })]
      },
      () => {}
    )

    expect(result.ok).toBe(false)
    expect(recorder.created).toEqual([])
    expect(recorder.networksCreated).toEqual([])
  })
})
