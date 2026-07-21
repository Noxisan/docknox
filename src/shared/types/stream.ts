import type { DockerError } from './docker-error'
import type { EngineTransport } from './engine'

/**
 * Streaming boundary types (§3).
 *
 * Continuous engine output never rides normal request/response IPC. Each subscription owns
 * a MessagePort from the stream worker straight to the renderer, tagged with an id so it
 * can always be torn down precisely.
 */

export type StreamRequest =
  | { readonly kind: 'events' }
  /** `tail` is how much history the engine replays before following live output. */
  | { readonly kind: 'logs'; readonly containerId: string; readonly tail: number }
  | { readonly kind: 'stats'; readonly containerId: string }
  /**
   * An interactive session inside a running container. The only stream that carries
   * traffic in both directions: keystrokes go up the same port frames come down.
   */
  | {
      readonly kind: 'exec'
      readonly containerId: string
      /**
       * Shell paths to try, in preference order. Paths rather than a command line: the
       * renderer opens terminals, it does not get to name arbitrary commands (§8).
       */
      readonly shells: readonly string[]
      readonly cols: number
      readonly rows: number
    }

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

/** One decoded line of container output. */
export interface LogLine {
  /** Monotonic per subscription — the renderer keys on it and never re-derives one. */
  readonly id: number
  /** Which engine channel wrote it. stderr is not an error, only a different channel. */
  readonly channel: 'stdout' | 'stderr'
  /** Undefined when the engine emitted a line without a parsable timestamp prefix. */
  readonly timestampMs: number | undefined
  readonly text: string
}

/**
 * One sample of a container's resource use.
 *
 * The engine reports raw counters; these are the derived figures a person reads. CPU is a
 * percentage of the whole host across all cores, matching what `docker stats` prints.
 */
export interface ContainerStats {
  readonly cpuPercent: number
  /** Working set: usage minus reclaimable page cache, which is what the process really holds. */
  readonly memoryBytes: number
  /** The container's limit, or the host's memory when it has none. */
  readonly memoryLimitBytes: number
  readonly memoryPercent: number
  readonly networkRxBytes: number
  readonly networkTxBytes: number
  readonly blockReadBytes: number
  readonly blockWriteBytes: number
  /** Processes inside the container; 0 when the engine does not report it. */
  readonly pids: number
  readonly sampledAtMs: number
}

export type StreamFrame =
  | { readonly type: 'open' }
  | { readonly type: 'event'; readonly event: EngineEvent }
  /** Lines are batched per engine chunk so a chatty container costs one message, not one per line. */
  | { readonly type: 'log'; readonly lines: readonly LogLine[] }
  | { readonly type: 'stats'; readonly stats: ContainerStats }
  /** Which shell actually started, once a candidate has been accepted. */
  | { readonly type: 'exec-ready'; readonly shell: string }
  /** Raw terminal output, already decoded to text. */
  | { readonly type: 'exec-output'; readonly data: string }
  /** The command finished; the session is over and the port will close. */
  | { readonly type: 'exec-exit'; readonly exitCode: number | undefined }
  /** The engine stream failed; the subscription is finished and will send nothing more. */
  | { readonly type: 'error'; readonly error: DockerError }
  | { readonly type: 'closed' }

/**
 * Renderer → worker traffic, sent back along the same port.
 *
 * Only exec uses this. Everything else is a one-way read, and a stream that cannot be
 * written to is a stream that cannot be misused.
 */
export type StreamInput =
  | { readonly type: 'input'; readonly data: string }
  | { readonly type: 'resize'; readonly cols: number; readonly rows: number }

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
