/**
 * Stack blueprints — what the container wizard builds (§6).
 *
 * A "stack" is one or more containers created together on a shared network and labelled as
 * a Compose project, so everything docknox already knows about Compose grouping applies to
 * what the wizard produces. The blueprint is the whole truth of what will be created: the
 * renderer composes it, the user reviews it, and the main process creates exactly that and
 * nothing more.
 */

export type ServiceCategory =
  'web' | 'runtime' | 'database' | 'cache' | 'search' | 'queue' | 'admin' | 'tooling'

export interface PortBinding {
  readonly containerPort: number
  /**
   * Undefined leaves the port unpublished — reachable inside the stack only. Written as an
   * explicit `| undefined` because this shape also comes back from schema validation,
   * where an absent key parses to undefined rather than being absent.
   */
  readonly hostPort?: number | undefined
  readonly protocol: 'tcp' | 'udp'
}

export interface EnvEntry {
  readonly key: string
  readonly value: string
  /** Masked in the UI and never logged (§8). */
  readonly secret?: boolean | undefined
}

export interface VolumeBinding {
  /** Named volume. Prefixed with the stack name when created, the way Compose does it. */
  readonly name: string
  readonly containerPath: string
}

/** One container in the blueprint, already resolved — no placeholders, no defaults left. */
export interface StackService {
  /** Unique within the stack; becomes the Compose service name and the container suffix. */
  readonly id: string
  readonly image: string
  readonly tag: string
  readonly ports: readonly PortBinding[]
  readonly env: readonly EnvEntry[]
  readonly volumes: readonly VolumeBinding[]
  /** Service ids that must be created and started first. */
  readonly dependsOn: readonly string[]
  readonly restart: RestartPolicy
  /** Where the block came from, so the review step can say so. */
  readonly source: 'catalogue' | 'hub'
}

export type RestartPolicy = 'no' | 'on-failure' | 'unless-stopped' | 'always'

export const RESTART_POLICIES: readonly RestartPolicy[] = [
  'no',
  'on-failure',
  'unless-stopped',
  'always'
]

export interface StackBlueprint {
  /** Compose project name: lowercase, the prefix for every container and volume. */
  readonly name: string
  readonly services: readonly StackService[]
}

/* --------------------------------------------------------------------- progress */

export type StackPhase = 'pulling' | 'network' | 'creating' | 'starting' | 'done' | 'failed'

/** Pushed to the renderer while a stack is being built, so the wizard can show real work. */
export interface StackProgress {
  readonly phase: StackPhase
  /** The service currently being worked on, when the phase concerns one. */
  readonly serviceId?: string
  /** 0–1 for the current image pull; absent when the phase has no measurable progress. */
  readonly ratio?: number
  /** i18n key describing what failed, set only on the failed phase. */
  readonly messageKey?: string
  /** Engine detail for a failure, e.g. a port conflict, shown verbatim as machine output. */
  readonly detail?: string
}

export interface StackResult {
  readonly project: string
  readonly created: readonly string[]
  readonly started: readonly string[]
}
