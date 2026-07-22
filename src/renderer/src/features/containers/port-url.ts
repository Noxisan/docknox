import type { PortMapping } from '@shared/types/container'
import type { EngineTransport } from '@shared/types/engine'

/** Addresses a container publishes on that mean "every interface", not a place to browse to. */
const WILDCARD_HOSTS: ReadonlySet<string> = new Set(['0.0.0.0', '::', ''])

/**
 * The host a browser should point at to reach a container's published port.
 *
 * Published ports live on whatever machine runs the engine: this box for a unix socket, the
 * remote host for a tcp connection. A port bound to a *specific* address is only reachable at
 * that address — but only when the engine is local, since a remote engine's `127.0.0.1`
 * binding is on the remote machine, not here. So a specific host IP is honoured for a local
 * (unix) engine and otherwise ignored in favour of the engine's own address.
 */
export function portHost(port: PortMapping, transport: EngineTransport): string {
  if (transport.kind === 'tcp') return transport.host
  if (port.hostIp !== undefined && !WILDCARD_HOSTS.has(port.hostIp)) return port.hostIp
  return 'localhost'
}

/**
 * A browsable `http://…` URL for a published port, or `undefined` when the port is not
 * something a browser can open: an unpublished (internal-only) port, or a udp/sctp port, has
 * no address to visit. Callers use the presence of a URL to decide whether the port is a link
 * or plain text.
 */
export function portOpenUrl(port: PortMapping, transport: EngineTransport): string | undefined {
  if (port.publicPort === undefined) return undefined
  if (port.protocol !== 'tcp') return undefined

  const host = portHost(port, transport)
  // An IPv6 literal has to be bracketed in a URL authority; a hostname or IPv4 does not.
  const authority = host.includes(':') ? `[${host}]` : host
  return `http://${authority}:${port.publicPort}`
}
