import { describe, expect, it } from 'vitest'
import { IPC_CHANNELS, ipcRequestSchemas } from '../../src/shared/ipc-contract'

/**
 * IPC boundary validation (§8, §11).
 *
 * Anything reaching a handler has already passed one of these schemas, so this is where
 * "malformed payloads are rejected" is actually proven.
 */
describe('ipcRequestSchemas', () => {
  it('covers every declared channel', () => {
    const channels = Object.values(IPC_CHANNELS).sort()
    expect(Object.keys(ipcRequestSchemas).sort()).toEqual(channels)
  })

  describe('connection:connect', () => {
    const schema = ipcRequestSchemas['connection:connect']

    it('accepts a valid context id', () => {
      expect(schema.safeParse({ contextId: 'default' }).success).toBe(true)
    })

    it('rejects a missing context id', () => {
      expect(schema.safeParse({}).success).toBe(false)
    })

    it('rejects an empty context id', () => {
      expect(schema.safeParse({ contextId: '' }).success).toBe(false)
    })

    it('rejects a non-string context id', () => {
      expect(schema.safeParse({ contextId: 42 }).success).toBe(false)
      expect(schema.safeParse({ contextId: null }).success).toBe(false)
    })

    it('rejects unknown keys rather than stripping them', () => {
      expect(schema.safeParse({ contextId: 'default', socketPath: '/tmp/evil.sock' }).success).toBe(
        false
      )
    })

    it('rejects an absurdly long context id', () => {
      expect(schema.safeParse({ contextId: 'x'.repeat(201) }).success).toBe(false)
    })

    it('rejects entirely wrong payload shapes', () => {
      expect(schema.safeParse(undefined).success).toBe(false)
      expect(schema.safeParse('default').success).toBe(false)
      expect(schema.safeParse([]).success).toBe(false)
    })
  })

  describe('payload-free channels', () => {
    const channels = [
      'connection:status',
      'connection:disconnect',
      'connection:list-contexts',
      'system:info',
      'system:version',
      'system:disk-usage'
    ] as const

    it.each(channels)('%s accepts no payload', (channel) => {
      expect(ipcRequestSchemas[channel].safeParse(undefined).success).toBe(true)
    })

    it.each(channels)('%s rejects an unexpected payload', (channel) => {
      expect(ipcRequestSchemas[channel].safeParse({ contextId: 'default' }).success).toBe(false)
    })
  })
})

/**
 * Destructive-path validation (§7, §8).
 *
 * The removal and kill channels only ever produce a *plan*, and the confirm channel takes
 * nothing but a token — so these schemas are the outer wall around the guard.
 */
describe('destructive request schemas', () => {
  const CONTAINER_ID = 'a1b2c3d4e5f6'
  const TOKEN = '11111111-2222-4333-8444-555555555555'

  describe('containers:request-remove', () => {
    const schema = ipcRequestSchemas['containers:request-remove']

    it('accepts a well-formed request', () => {
      expect(
        schema.safeParse({ ids: [CONTAINER_ID], force: false, removeVolumes: false }).success
      ).toBe(true)
    })

    it('rejects an empty batch', () => {
      expect(schema.safeParse({ ids: [], force: false, removeVolumes: false }).success).toBe(false)
    })

    it('rejects an unbounded batch', () => {
      const ids = Array.from({ length: 501 }, (_, i) => `container-${i}`)
      expect(schema.safeParse({ ids, force: false, removeVolumes: false }).success).toBe(false)
    })

    it('requires the destructive flags to be explicit booleans', () => {
      expect(schema.safeParse({ ids: [CONTAINER_ID], removeVolumes: false }).success).toBe(false)
      expect(
        schema.safeParse({ ids: [CONTAINER_ID], force: 'yes', removeVolumes: false }).success
      ).toBe(false)
      expect(schema.safeParse({ ids: [CONTAINER_ID], force: 1, removeVolumes: 1 }).success).toBe(
        false
      )
    })

    it('rejects smuggled extra keys', () => {
      expect(
        schema.safeParse({ ids: [CONTAINER_ID], force: false, removeVolumes: false, token: TOKEN })
          .success
      ).toBe(false)
    })
  })

  describe('danger:confirm', () => {
    const schema = ipcRequestSchemas['danger:confirm']

    it('accepts a uuid token', () => {
      expect(schema.safeParse({ token: TOKEN }).success).toBe(true)
    })

    it('rejects anything that is not a uuid', () => {
      expect(schema.safeParse({ token: 'let-me-in' }).success).toBe(false)
      expect(schema.safeParse({ token: '' }).success).toBe(false)
      expect(schema.safeParse({ token: 42 }).success).toBe(false)
      expect(schema.safeParse({}).success).toBe(false)
    })

    it('carries nothing but the token, so a confirmation cannot be retargeted', () => {
      expect(schema.safeParse({ token: TOKEN, ids: ['other-container'] }).success).toBe(false)
    })
  })

  describe('containers:act', () => {
    const schema = ipcRequestSchemas['containers:act']

    it('accepts the non-destructive lifecycle actions', () => {
      for (const kind of ['start', 'stop', 'restart', 'pause', 'unpause']) {
        expect(schema.safeParse({ action: { kind, id: CONTAINER_ID } }).success).toBe(true)
      }
    })

    // The guarded operations must be unreachable through the ungated action channel (§7).
    it('rejects destructive kinds outright', () => {
      expect(schema.safeParse({ action: { kind: 'remove', id: CONTAINER_ID } }).success).toBe(false)
      expect(schema.safeParse({ action: { kind: 'kill', id: CONTAINER_ID } }).success).toBe(false)
    })

    it('accepts a rename with a valid name', () => {
      expect(
        schema.safeParse({ action: { kind: 'rename', id: CONTAINER_ID, name: 'web-1.new' } })
          .success
      ).toBe(true)
    })

    it('rejects a rename whose name breaks the daemon grammar or is missing', () => {
      const bad = ['', 'a', '-leading-dash', 'has space', 'slash/name', 'x'.repeat(256)]
      for (const name of bad) {
        expect(
          schema.safeParse({ action: { kind: 'rename', id: CONTAINER_ID, name } }).success
        ).toBe(false)
      }
      // The name is required, not optional.
      expect(schema.safeParse({ action: { kind: 'rename', id: CONTAINER_ID } }).success).toBe(false)
    })
  })

  describe('networks:create', () => {
    const schema = ipcRequestSchemas['networks:create']

    it('accepts a valid name with the internal flag', () => {
      expect(schema.safeParse({ name: 'app-net', internal: false }).success).toBe(true)
      expect(schema.safeParse({ name: 'app-net', internal: true }).success).toBe(true)
    })

    it('rejects a bad name, a missing flag, or extra keys', () => {
      expect(schema.safeParse({ name: '-bad', internal: false }).success).toBe(false)
      // internal is required, not defaulted.
      expect(schema.safeParse({ name: 'app-net' }).success).toBe(false)
      // A driver is not accepted through this schema.
      expect(schema.safeParse({ name: 'app-net', internal: false, driver: 'macvlan' }).success).toBe(
        false
      )
    })
  })

  describe('images:tag', () => {
    const schema = ipcRequestSchemas['images:tag']

    it('accepts an image id and a reference', () => {
      expect(schema.safeParse({ imageId: 'sha256:abc', reference: 'myapp:1.0' }).success).toBe(true)
    })

    it('rejects a missing field, whitespace in the reference, or extra keys', () => {
      expect(schema.safeParse({ imageId: 'sha256:abc' }).success).toBe(false)
      expect(schema.safeParse({ imageId: 'sha256:abc', reference: 'my app' }).success).toBe(false)
      expect(
        schema.safeParse({ imageId: 'sha256:abc', reference: 'myapp', force: true }).success
      ).toBe(false)
    })
  })

  describe('images:history', () => {
    const schema = ipcRequestSchemas['images:history']

    it('accepts an image id', () => {
      expect(schema.safeParse({ imageId: 'sha256:abc' }).success).toBe(true)
    })

    it('rejects an empty id, a missing id, or extra keys', () => {
      expect(schema.safeParse({ imageId: '' }).success).toBe(false)
      expect(schema.safeParse({}).success).toBe(false)
      expect(schema.safeParse({ imageId: 'sha256:abc', depth: 5 }).success).toBe(false)
    })
  })

  describe('networks:connect / networks:disconnect', () => {
    for (const channel of ['networks:connect', 'networks:disconnect'] as const) {
      const schema = ipcRequestSchemas[channel]

      it(`${channel} accepts a network and container id`, () => {
        expect(schema.safeParse({ networkId: 'net1', containerId: 'web' }).success).toBe(true)
      })

      it(`${channel} rejects a missing id, an empty id, or extra keys`, () => {
        expect(schema.safeParse({ networkId: 'net1' }).success).toBe(false)
        expect(schema.safeParse({ networkId: '', containerId: 'web' }).success).toBe(false)
        expect(
          schema.safeParse({ networkId: 'net1', containerId: 'web', force: true }).success
        ).toBe(false)
      })
    }
  })

  describe('volumes:create', () => {
    const schema = ipcRequestSchemas['volumes:create']

    it('accepts a valid volume name', () => {
      expect(schema.safeParse({ name: 'app-data' }).success).toBe(true)
    })

    it('rejects a name that breaks the daemon grammar, is missing, or brings extra keys', () => {
      for (const name of ['', 'a', '-lead', 'has space', 'x'.repeat(256)]) {
        expect(schema.safeParse({ name }).success).toBe(false)
      }
      expect(schema.safeParse({}).success).toBe(false)
      expect(schema.safeParse({ name: 'app-data', driver: 'local' }).success).toBe(false)
    })
  })

  describe('images:request-prune', () => {
    const schema = ipcRequestSchemas['images:request-prune']

    it('accepts the two known scopes', () => {
      expect(schema.safeParse({ scope: 'dangling' }).success).toBe(true)
      expect(schema.safeParse({ scope: 'unused' }).success).toBe(true)
    })

    it('rejects an unknown scope rather than defaulting to one', () => {
      // Defaulting here would let a typo silently widen what gets deleted (§7).
      expect(schema.safeParse({ scope: 'all' }).success).toBe(false)
      expect(schema.safeParse({ scope: '' }).success).toBe(false)
      expect(schema.safeParse({}).success).toBe(false)
    })

    it('rejects an id list smuggled in beside the scope', () => {
      expect(schema.safeParse({ scope: 'dangling', ids: ['sha256:a'] }).success).toBe(false)
    })
  })

  describe('images:pull', () => {
    const schema = ipcRequestSchemas['images:pull']

    it('accepts the reference shapes people actually type', () => {
      for (const reference of [
        'nginx',
        'nginx:1.27',
        'library/nginx:latest',
        'ghcr.io/shopware/docker-dev:php8.3-node22-caddy',
        'localhost:5000/team/app:2.1',
        'nginx@sha256:aaaa'
      ]) {
        expect(schema.safeParse({ reference }).success).toBe(true)
      }
    })

    it('rejects whitespace and shell punctuation', () => {
      // A reference is a registry path; anything that looks like a command is not one.
      for (const reference of ['nginx 1.27', 'nginx; rm -rf /', 'nginx$(id)', '`nginx`', '']) {
        expect(schema.safeParse({ reference }).success).toBe(false)
      }
    })

    it('rejects an unbounded reference', () => {
      expect(schema.safeParse({ reference: 'n'.repeat(256) }).success).toBe(false)
    })
  })

  describe('images:request-remove', () => {
    const schema = ipcRequestSchemas['images:request-remove']

    it('accepts a bounded id list with an explicit force flag', () => {
      expect(schema.safeParse({ ids: ['sha256:a'], force: false }).success).toBe(true)
    })

    it('requires force to be stated rather than inferred', () => {
      expect(schema.safeParse({ ids: ['sha256:a'] }).success).toBe(false)
    })

    it('rejects an empty or unbounded batch', () => {
      expect(schema.safeParse({ ids: [], force: false }).success).toBe(false)
      expect(
        schema.safeParse({ ids: Array.from({ length: 501 }, () => 'sha256:a'), force: false })
          .success
      ).toBe(false)
    })
  })

  describe('volumes:request-prune', () => {
    const schema = ipcRequestSchemas['volumes:request-prune']

    it('accepts the two scopes', () => {
      expect(schema.safeParse({ scope: 'anonymous' }).success).toBe(true)
      expect(schema.safeParse({ scope: 'unused' }).success).toBe(true)
    })

    it('rejects anything else rather than widening the sweep', () => {
      // A typo must not silently become "delete more than you meant" (§7).
      expect(schema.safeParse({ scope: 'all' }).success).toBe(false)
      expect(schema.safeParse({}).success).toBe(false)
      expect(schema.safeParse({ scope: 'unused', names: ['x'] }).success).toBe(false)
    })
  })

  describe('volumes:request-remove', () => {
    const schema = ipcRequestSchemas['volumes:request-remove']

    it('accepts a bounded list of names', () => {
      expect(schema.safeParse({ names: ['shop_mysql_data'] }).success).toBe(true)
    })

    it('rejects an empty or unbounded batch', () => {
      expect(schema.safeParse({ names: [] }).success).toBe(false)
      expect(schema.safeParse({ names: Array.from({ length: 501 }, () => 'v') }).success).toBe(
        false
      )
    })
  })

  describe('stacks:create', () => {
    const schema = ipcRequestSchemas['stacks:create']

    const service = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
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
    })

    const blueprint = (overrides: Record<string, unknown> = {}): unknown => ({
      blueprint: { name: 'shop', services: [service()], ...overrides }
    })

    it('accepts a well-formed blueprint', () => {
      expect(schema.safeParse(blueprint()).success).toBe(true)
    })

    it('rejects a project name the engine would refuse', () => {
      expect(schema.safeParse(blueprint({ name: 'My Stack' })).success).toBe(false)
      expect(schema.safeParse(blueprint({ name: '-leading' })).success).toBe(false)
      expect(schema.safeParse(blueprint({ name: '' })).success).toBe(false)
    })

    it('rejects an empty or absurdly large stack', () => {
      expect(schema.safeParse(blueprint({ services: [] })).success).toBe(false)
      expect(
        schema.safeParse(blueprint({ services: Array.from({ length: 21 }, () => service()) }))
          .success
      ).toBe(false)
    })

    it('rejects duplicate service ids', () => {
      // Two services with one id collide on container name and would silently create one.
      expect(schema.safeParse(blueprint({ services: [service(), service()] })).success).toBe(false)
    })

    it('rejects a port outside the valid range', () => {
      const bad = service({ ports: [{ containerPort: 0, protocol: 'tcp' }] })
      expect(schema.safeParse(blueprint({ services: [bad] })).success).toBe(false)

      const huge = service({ ports: [{ containerPort: 70000, protocol: 'tcp' }] })
      expect(schema.safeParse(blueprint({ services: [huge] })).success).toBe(false)
    })

    it('rejects a relative mount path', () => {
      // A bind target has to be absolute; anything else is a malformed request.
      const bad = service({ volumes: [{ name: 'data', containerPath: 'var/lib' }] })
      expect(schema.safeParse(blueprint({ services: [bad] })).success).toBe(false)
    })

    it('rejects a host bind smuggled in as a volume name', () => {
      const bad = service({ volumes: [{ name: '/etc', containerPath: '/host' }] })
      expect(schema.safeParse(blueprint({ services: [bad] })).success).toBe(false)
    })

    it('rejects unknown keys rather than passing them to the engine', () => {
      const bad = service({ Privileged: true })
      expect(schema.safeParse(blueprint({ services: [bad] })).success).toBe(false)
    })

    it('rejects an unknown restart policy', () => {
      expect(
        schema.safeParse(blueprint({ services: [service({ restart: 'sometimes' })] })).success
      ).toBe(false)
    })

    it('rejects an environment key that is not a variable name', () => {
      const bad = service({ env: [{ key: 'not a key', value: 'x' }] })
      expect(schema.safeParse(blueprint({ services: [bad] })).success).toBe(false)
    })
  })

  describe('hub:search', () => {
    const schema = ipcRequestSchemas['hub:search']

    it('accepts a query', () => {
      expect(schema.safeParse({ query: 'nginx' }).success).toBe(true)
    })

    it('rejects an empty or oversized query', () => {
      expect(schema.safeParse({ query: '' }).success).toBe(false)
      expect(schema.safeParse({ query: 'x'.repeat(121) }).success).toBe(false)
    })
  })

  describe('streams:subscribe', () => {
    const schema = ipcRequestSchemas['streams:subscribe']

    it('accepts a known stream kind', () => {
      expect(schema.safeParse({ subscriptionId: TOKEN, request: { kind: 'events' } }).success).toBe(
        true
      )
    })

    it('rejects an unknown stream kind', () => {
      expect(
        schema.safeParse({ subscriptionId: TOKEN, request: { kind: 'everything' } }).success
      ).toBe(false)
    })

    it('requires a uuid subscription id', () => {
      expect(schema.safeParse({ subscriptionId: 'abc', request: { kind: 'events' } }).success).toBe(
        false
      )
    })

    const logs = (request: Record<string, unknown>): boolean =>
      schema.safeParse({ subscriptionId: TOKEN, request }).success

    it('accepts a log subscription', () => {
      expect(logs({ kind: 'logs', containerId: 'abc123', tail: 500 })).toBe(true)
      expect(logs({ kind: 'logs', containerId: 'abc123', tail: 0 })).toBe(true)
    })

    it('rejects a log subscription without a container', () => {
      expect(logs({ kind: 'logs', tail: 500 })).toBe(false)
      expect(logs({ kind: 'logs', containerId: '', tail: 500 })).toBe(false)
    })

    it('rejects a tail that is negative, fractional or unbounded', () => {
      expect(logs({ kind: 'logs', containerId: 'abc123', tail: -1 })).toBe(false)
      expect(logs({ kind: 'logs', containerId: 'abc123', tail: 1.5 })).toBe(false)
      expect(logs({ kind: 'logs', containerId: 'abc123', tail: 5001 })).toBe(false)
      expect(logs({ kind: 'logs', containerId: 'abc123', tail: 'all' })).toBe(false)
    })

    it('rejects extra keys smuggled into a log subscription', () => {
      expect(logs({ kind: 'logs', containerId: 'abc123', tail: 10, since: 0 })).toBe(false)
    })
  })
})
