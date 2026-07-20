import type { DockerError } from './docker-error'

/**
 * How docknox reaches an engine. docknox never starts an engine — it only connects to
 * one the user already runs (§1).
 */
export type EngineTransport =
  | { readonly kind: 'unix'; readonly socketPath: string }
  | { readonly kind: 'tcp'; readonly host: string; readonly port: number; readonly tls: boolean }

export interface EngineContext {
  readonly id: string
  readonly name: string
  readonly transport: EngineTransport
  /**
   * Drives the "this is not your local engine" treatment in the UI (§7, §9). A remote
   * engine must never be visually mistakable for the local socket.
   */
  readonly isLocal: boolean
  /** True when the socket lives under the user's runtime dir rather than /var/run (§7). */
  readonly isRootless: boolean
}

/** Minimal identity shown next to the connection indicator once a handshake succeeds. */
export interface EngineIdentity {
  readonly serverVersion: string
  readonly apiVersion: string
  readonly os: string
  readonly arch: string
}

export type ConnectionState =
  | { readonly status: 'disconnected' }
  | { readonly status: 'connecting'; readonly context: EngineContext }
  | {
      readonly status: 'connected'
      readonly context: EngineContext
      readonly engine: EngineIdentity
    }
  | { readonly status: 'error'; readonly context: EngineContext; readonly error: DockerError }
