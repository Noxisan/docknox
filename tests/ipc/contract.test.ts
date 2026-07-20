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
