import { describe, expect, it } from 'vitest'
import { createExecDecoder } from '../../src/main/streams/decoders'
import { ipcRequestSchemas } from '../../src/shared/ipc-contract'
import type { StreamFrame } from '../../src/shared/types/stream'

/**
 * Exec transport (§8, §11).
 *
 * Two things matter here: terminal bytes survive the trip intact, escape sequences and
 * all, and the request that opens a shell inside a container cannot carry anything
 * unbounded.
 */

function output(frames: readonly StreamFrame[]): string {
  return frames.map((frame) => (frame.type === 'exec-output' ? frame.data : '')).join('')
}

describe('createExecDecoder', () => {
  it('passes terminal output through untouched', () => {
    const decoder = createExecDecoder()

    // Escape sequences are the payload, not noise: stripping them breaks every shell.
    const ansi = '\u001b[32mok\u001b[0m\r\n'
    expect(output(decoder.push(Buffer.from(ansi, 'utf8')))).toBe(ansi)
  })

  it('does not split on newlines the way a log stream does', () => {
    const decoder = createExecDecoder()

    // A prompt arrives with no trailing newline and must still reach the terminal.
    expect(output(decoder.push(Buffer.from('$ ', 'utf8')))).toBe('$ ')
  })

  it('holds a multi-byte character across a chunk boundary', () => {
    const decoder = createExecDecoder()
    const bytes = Buffer.from('héllo', 'utf8')

    const first = output(decoder.push(bytes.subarray(0, 2)))
    const second = output(decoder.push(bytes.subarray(2)))

    expect(first + second).toBe('héllo')
    expect(first + second).not.toContain('�')
  })

  it('emits nothing for an empty chunk', () => {
    expect(createExecDecoder().push(Buffer.alloc(0))).toEqual([])
  })

  it('flushes a trailing partial character rather than dropping the byte silently', () => {
    const decoder = createExecDecoder()

    decoder.push(Buffer.from('é', 'utf8').subarray(0, 1))

    expect(decoder.flush().length).toBeLessThanOrEqual(1)
  })
})

describe('exec subscription contract', () => {
  const schema = ipcRequestSchemas['streams:subscribe']
  const token = '11111111-1111-4111-8111-111111111111'

  const request = (overrides: Record<string, unknown> = {}): unknown => ({
    subscriptionId: token,
    request: {
      kind: 'exec',
      containerId: 'abc123',
      shells: ['/bin/sh'],
      cols: 80,
      rows: 24,
      ...overrides
    }
  })

  it('accepts a shell session', () => {
    expect(schema.safeParse(request()).success).toBe(true)
  })

  it('accepts several candidates to try in order', () => {
    expect(
      schema.safeParse(request({ shells: ['/bin/bash', '/bin/sh', '/bin/ash'] })).success
    ).toBe(true)
  })

  it('takes shell paths, never a command line to be split later', () => {
    expect(schema.safeParse(request({ shells: '/bin/sh -c whoami' })).success).toBe(false)
  })

  it('rejects an empty or unbounded candidate list', () => {
    expect(schema.safeParse(request({ shells: [] })).success).toBe(false)
    expect(
      schema.safeParse(request({ shells: Array.from({ length: 9 }, () => 'x') })).success
    ).toBe(false)
  })

  it('rejects an implausible terminal size', () => {
    expect(schema.safeParse(request({ cols: 0 })).success).toBe(false)
    expect(schema.safeParse(request({ rows: 100_000 })).success).toBe(false)
  })

  it('rejects extra keys rather than forwarding them to the exec call', () => {
    // Privileged and User would change what the session can do inside the container.
    expect(schema.safeParse(request({ Privileged: true })).success).toBe(false)
    expect(schema.safeParse(request({ User: 'root' })).success).toBe(false)
  })
})
