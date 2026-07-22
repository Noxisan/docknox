import { describe, expect, it } from 'vitest'
import type { PortMapping } from '../../src/shared/types/container'
import type { EngineTransport } from '../../src/shared/types/engine'
import { portHost, portOpenUrl } from '../../src/renderer/src/features/containers/port-url'

/**
 * Resolving a browsable URL for a published port (§11).
 *
 * The subtlety this pins down is §7's: a published port lives on the machine running the
 * engine, so the reachable host differs between a local socket and a remote tcp connection —
 * and a container's own bind address only helps when the engine is local.
 */

const UNIX: EngineTransport = { kind: 'unix', socketPath: '/var/run/docker.sock' }
const REMOTE: EngineTransport = { kind: 'tcp', host: 'build-01.internal', port: 2376, tls: true }

function port(over: Partial<PortMapping> & { privatePort: number }): PortMapping {
  return { protocol: 'tcp', ...over }
}

describe('portOpenUrl', () => {
  it('builds an http url for a published tcp port on a local engine', () => {
    expect(portOpenUrl(port({ privatePort: 80, publicPort: 8080 }), UNIX)).toBe(
      'http://localhost:8080'
    )
  })

  it('has no url for an unpublished (internal-only) port', () => {
    expect(portOpenUrl(port({ privatePort: 5432 }), UNIX)).toBeUndefined()
  })

  it('has no url for a udp port — there is nothing a browser can open', () => {
    expect(
      portOpenUrl(port({ privatePort: 53, publicPort: 53, protocol: 'udp' }), UNIX)
    ).toBeUndefined()
  })

  it('points at the remote host when the engine is reached over tcp', () => {
    expect(portOpenUrl(port({ privatePort: 80, publicPort: 8080 }), REMOTE)).toBe(
      'http://build-01.internal:8080'
    )
  })

  it('honours a specific bind address on a local engine', () => {
    expect(
      portOpenUrl(port({ privatePort: 80, publicPort: 8080, hostIp: '127.0.0.1' }), UNIX)
    ).toBe('http://127.0.0.1:8080')
  })

  it('ignores a remote container’s bind address, which is not reachable from here', () => {
    // 127.0.0.1 on the remote box is the remote box's loopback, not ours.
    expect(
      portOpenUrl(port({ privatePort: 80, publicPort: 8080, hostIp: '127.0.0.1' }), REMOTE)
    ).toBe('http://build-01.internal:8080')
  })

  it('treats a wildcard bind address as the engine host', () => {
    for (const hostIp of ['0.0.0.0', '::', '']) {
      expect(portOpenUrl(port({ privatePort: 80, publicPort: 8080, hostIp }), UNIX)).toBe(
        'http://localhost:8080'
      )
    }
  })

  it('brackets an IPv6 literal in the authority', () => {
    expect(
      portOpenUrl(port({ privatePort: 80, publicPort: 8080, hostIp: '2001:db8::1' }), UNIX)
    ).toBe('http://[2001:db8::1]:8080')
  })
})

describe('portHost', () => {
  it('is localhost for a wildcard bind on a local engine', () => {
    expect(portHost(port({ privatePort: 80, publicPort: 8080, hostIp: '0.0.0.0' }), UNIX)).toBe(
      'localhost'
    )
  })
})
