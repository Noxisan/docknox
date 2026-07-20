import Docker from 'dockerode'
import type { ConnectionState, EngineContext, EngineIdentity } from '@shared/types/engine'
import type { DockerError } from '@shared/types/docker-error'
import { err, ok, type Result } from '@shared/types/result'
import { connectionError, toDockerError } from './errors'
import { autoConnectCandidate, discoverContexts } from './contexts'

/**
 * The single owner of the Docker Engine client (§3).
 *
 * Nothing else in docknox constructs a Docker client or opens the socket; services ask the
 * manager for a handle. That keeps "which engine am I talking to" a single answer rather
 * than something each service decides for itself.
 */

export interface EngineHandle {
  readonly client: Docker
  readonly context: EngineContext
}

/** A dead socket must degrade to "not connected", never hang the UI (§5). */
const HANDSHAKE_TIMEOUT_MS = 5_000

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(Object.assign(new Error('Engine handshake timed out'), { code: 'ETIMEDOUT' }))
    }, ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (cause: unknown) => {
        clearTimeout(timer)
        reject(cause instanceof Error ? cause : new Error(String(cause)))
      }
    )
  })
}

function createClient(context: EngineContext): Result<Docker, DockerError> {
  const { transport } = context

  if (transport.kind === 'unix') {
    return ok(new Docker({ socketPath: transport.socketPath }))
  }

  if (transport.tls) {
    // Remote TLS needs client certs held encrypted at rest (§8). Until that store exists,
    // refuse clearly rather than silently connecting without verification.
    return err(
      connectionError(
        'tls-required',
        'TLS client certificates are not configured for this context.'
      )
    )
  }

  return ok(new Docker({ host: transport.host, port: transport.port, protocol: 'http' }))
}

interface RawVersion {
  readonly Version?: string
  readonly ApiVersion?: string
  readonly Os?: string
  readonly Arch?: string
}

function toIdentity(raw: RawVersion): EngineIdentity {
  return {
    serverVersion: raw.Version ?? 'unknown',
    apiVersion: raw.ApiVersion ?? 'unknown',
    os: raw.Os ?? 'unknown',
    arch: raw.Arch ?? 'unknown'
  }
}

export type ConnectionListener = (state: ConnectionState) => void

export class ConnectionManager {
  #state: ConnectionState = { status: 'disconnected' }
  #handle: EngineHandle | undefined
  #contexts: readonly EngineContext[] = []
  readonly #listeners = new Set<ConnectionListener>()

  getState(): ConnectionState {
    return this.#state
  }

  listContexts(): readonly EngineContext[] {
    // Re-scanned on demand: a socket can appear or vanish while the app is open.
    this.#contexts = discoverContexts()
    return this.#contexts
  }

  subscribe(listener: ConnectionListener): () => void {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  /**
   * Returns the live engine handle for services, or a typed error when disconnected.
   * Services never fabricate state when this fails — the engine is the source of truth (§6).
   */
  requireHandle(): Result<EngineHandle, DockerError> {
    if (this.#handle === undefined) {
      return err(connectionError('socket-unreachable', 'No engine is currently connected.'))
    }
    return ok(this.#handle)
  }

  /**
   * Connects to a local socket if one is present. Never reaches a remote host (§7).
   */
  async autoConnect(): Promise<ConnectionState> {
    const candidate = autoConnectCandidate(this.listContexts())
    if (candidate === undefined) {
      this.#setState({ status: 'disconnected' })
      return this.#state
    }
    const result = await this.connect(candidate.id)
    return result.ok ? result.value : this.#state
  }

  async connect(contextId: string): Promise<Result<ConnectionState, DockerError>> {
    const context = this.listContexts().find((c) => c.id === contextId)
    if (context === undefined) {
      return err(connectionError('socket-unreachable', `Unknown context: ${contextId}`))
    }

    this.#setState({ status: 'connecting', context })

    const client = createClient(context)
    if (!client.ok) {
      this.#setState({ status: 'error', context, error: client.error })
      return err(client.error)
    }

    try {
      await withTimeout(client.value.ping(), HANDSHAKE_TIMEOUT_MS)
      const raw = (await withTimeout(client.value.version(), HANDSHAKE_TIMEOUT_MS)) as RawVersion
      const identity = toIdentity(raw)

      this.#handle = { client: client.value, context }
      this.#setState({ status: 'connected', context, engine: identity })
      return ok(this.#state)
    } catch (cause) {
      const error = toDockerError(cause)
      // A failed handshake must leave no half-open handle behind.
      this.#handle = undefined
      this.#setState({ status: 'error', context, error })
      return err(error)
    }
  }

  disconnect(): ConnectionState {
    this.#handle = undefined
    this.#setState({ status: 'disconnected' })
    return this.#state
  }

  #setState(state: ConnectionState): void {
    this.#state = state
    for (const listener of this.#listeners) {
      listener(state)
    }
  }
}
