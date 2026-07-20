import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { EngineContext, EngineTransport } from '@shared/types/engine'

/**
 * Discovers the engines docknox could talk to (§7).
 *
 * Discovery only ever *offers* a context. Nothing here connects, and remote hosts are
 * returned so the user can pick them deliberately — never so they can be dialled silently.
 */

export const DEFAULT_SOCKET_PATH = '/var/run/docker.sock'

export interface ContextDiscoveryDeps {
  readonly env: NodeJS.ProcessEnv
  readonly exists: (path: string) => boolean
}

const defaultDeps: ContextDiscoveryDeps = { env: process.env, exists: existsSync }

/** Parses a DOCKER_HOST value. Returns undefined for schemes docknox cannot serve. */
export function parseDockerHost(value: string): EngineTransport | undefined {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    // A bare path is treated as a socket, matching the CLI's leniency.
    return value.startsWith('/') ? { kind: 'unix', socketPath: value } : undefined
  }

  switch (url.protocol) {
    case 'unix:':
    case 'fd:':
      return url.pathname.length > 0 ? { kind: 'unix', socketPath: url.pathname } : undefined
    case 'tcp:':
    case 'http:':
      return { kind: 'tcp', host: url.hostname, port: Number(url.port) || 2375, tls: false }
    case 'https:':
      return { kind: 'tcp', host: url.hostname, port: Number(url.port) || 2376, tls: true }
    default:
      // ssh:// and anything else needs transport support docknox does not have yet.
      return undefined
  }
}

export function discoverContexts(
  deps: ContextDiscoveryDeps = defaultDeps
): readonly EngineContext[] {
  const contexts: EngineContext[] = []
  const seen = new Set<string>()

  const push = (context: EngineContext): void => {
    const key =
      context.transport.kind === 'unix'
        ? `unix:${context.transport.socketPath}`
        : `tcp:${context.transport.host}:${context.transport.port}`
    if (seen.has(key)) return
    seen.add(key)
    contexts.push(context)
  }

  // A rootless socket is listed first: it is the least-privileged option available (§7).
  const runtimeDir = deps.env['XDG_RUNTIME_DIR']
  if (runtimeDir !== undefined && runtimeDir.length > 0) {
    const rootlessSocket = join(runtimeDir, 'docker.sock')
    if (deps.exists(rootlessSocket)) {
      push({
        id: 'rootless',
        name: 'Rootless',
        transport: { kind: 'unix', socketPath: rootlessSocket },
        isLocal: true,
        isRootless: true
      })
    }
  }

  if (deps.exists(DEFAULT_SOCKET_PATH)) {
    push({
      id: 'default',
      name: 'Local',
      transport: { kind: 'unix', socketPath: DEFAULT_SOCKET_PATH },
      isLocal: true,
      isRootless: false
    })
  }

  const dockerHost = deps.env['DOCKER_HOST']
  if (dockerHost !== undefined && dockerHost.length > 0) {
    const transport = parseDockerHost(dockerHost)
    if (transport !== undefined) {
      push({
        id: 'docker-host',
        name: 'DOCKER_HOST',
        transport,
        isLocal: transport.kind === 'unix',
        isRootless: false
      })
    }
  }

  return contexts
}

/**
 * The context docknox may connect to without being asked.
 *
 * Deliberately restricted to local unix sockets: a remote engine is always an explicit
 * opt-in, never the result of an env var happening to be set (§7).
 */
export function autoConnectCandidate(
  contexts: readonly EngineContext[]
): EngineContext | undefined {
  return contexts.find((c) => c.isLocal && c.transport.kind === 'unix')
}
