/**
 * Container view models (§6 — map, don't leak).
 */

export type ContainerState =
  'created' | 'running' | 'paused' | 'restarting' | 'removing' | 'exited' | 'dead'

/** `none` means the image declares no healthcheck, which is not a failure. */
export type ContainerHealth = 'healthy' | 'unhealthy' | 'starting' | 'none'

export interface PortMapping {
  readonly privatePort: number
  readonly publicPort?: number
  readonly protocol: 'tcp' | 'udp' | 'sctp'
  readonly hostIp?: string
}

export interface MountSummary {
  readonly type: string
  readonly source: string
  readonly destination: string
  readonly readOnly: boolean
  readonly name?: string
}

/** Compose is a first-class grouping in the UI (§1), so it is resolved during mapping. */
export interface ComposeRef {
  readonly project: string
  readonly service: string
}

export interface ContainerSummary {
  readonly id: string
  readonly shortId: string
  readonly name: string
  readonly image: string
  readonly imageId: string
  readonly command: string
  readonly createdAtMs: number
  readonly state: ContainerState
  /** The engine's own status text, e.g. "Up 2 hours (healthy)". */
  readonly statusText: string
  readonly health: ContainerHealth
  readonly ports: readonly PortMapping[]
  readonly mounts: readonly MountSummary[]
  readonly networks: readonly string[]
  readonly compose?: ComposeRef
  /**
   * True when the container has at least one named volume or bind mount, i.e. removing it
   * with volume removal would destroy data. Drives the guard's warning (§7).
   */
  readonly hasNamedVolumes: boolean
}

export interface ContainerDetail extends ContainerSummary {
  readonly restartCount: number
  readonly platform: string
  readonly startedAtMs: number | undefined
  readonly finishedAtMs: number | undefined
  readonly exitCode: number | undefined
  readonly oomKilled: boolean
  /**
   * Environment variable *names* only. Values frequently contain secrets and are never
   * sent to the renderer by default (§8).
   */
  readonly envNames: readonly string[]
}

/** Non-destructive lifecycle actions — these run without confirmation (§7). */
export type ContainerAction =
  | { readonly kind: 'start'; readonly id: string }
  | { readonly kind: 'stop'; readonly id: string }
  | { readonly kind: 'restart'; readonly id: string }
  | { readonly kind: 'pause'; readonly id: string }
  | { readonly kind: 'unpause'; readonly id: string }
  | { readonly kind: 'rename'; readonly id: string; readonly name: string }

export type ContainerActionKind = ContainerAction['kind']

/**
 * Docker's own container-name grammar: an alphanumeric start, then word-ish characters
 * (letters, digits, `_`, `.`, `-`), at least two characters long. Shared so the IPC schema
 * and the rename field validate against exactly the same rule the daemon enforces.
 */
export const CONTAINER_NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/
