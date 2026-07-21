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
