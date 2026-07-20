import type { DockerError } from './docker-error'
import type { EngineTransport } from './engine'

/**
 * Streaming boundary types (§3).
 *
 * Continuous engine output never rides normal request/response IPC. Each subscription owns
 * a MessagePort from the stream worker straight to the renderer, tagged with an id so it
 * can always be torn down precisely.
 */

/** Extended as logs, stats and exec land; the plumbing is shape-agnostic. */
export type StreamRequest = { readonly kind: 'events' }

export type StreamKind = StreamRequest['kind']

export interface EngineEvent {
  /** Stable per frame so the UI can key on it without re-deriving one. */
  readonly id: string
  /** `container`, `image`, `volume`, `network`, `daemon`, … */
  readonly type: string
  /** `start`, `die`, `destroy`, `health_status: healthy`, … */
  readonly action: string
  readonly actorId: string
  readonly actorName: string | undefined
  readonly timestampMs: number
}

export type StreamFrame =
  | { readonly type: 'open' }
  | { readonly type: 'event'; readonly event: EngineEvent }
  /** The engine stream failed; the subscription is finished and will send nothing more. */
  | { readonly type: 'error'; readonly error: DockerError }
  | { readonly type: 'closed' }

/* ------------------------------------------------- main ⇄ stream worker protocol */

export type WorkerCommand =
  | { readonly type: 'connect'; readonly transport: EngineTransport }
  | { readonly type: 'disconnect' }
  | { readonly type: 'subscribe'; readonly subscriptionId: string; readonly request: StreamRequest }
  | { readonly type: 'unsubscribe'; readonly subscriptionId: string }
  | { readonly type: 'shutdown' }

export type WorkerNotice =
  | { readonly type: 'ready' }
  | { readonly type: 'subscribed'; readonly subscriptionId: string }
  | { readonly type: 'closed'; readonly subscriptionId: string }
  | {
      readonly type: 'failed'
      readonly subscriptionId: string
      readonly error: DockerError
    }
