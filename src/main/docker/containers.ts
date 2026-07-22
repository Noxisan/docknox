import type {
  ComposeRef,
  ContainerAction,
  ContainerDetail,
  ContainerHealth,
  ContainerState,
  ContainerSummary,
  MountSummary,
  PortMapping
} from '@shared/types/container'
import type { DangerPlan, DangerTarget } from '@shared/types/danger'
import type { DockerError } from '@shared/types/docker-error'
import { err, ok, type Result } from '@shared/types/result'
import type { EngineHandle } from './connection'
import { toDockerError } from './errors'
import type { DangerGuard } from './guard/danger-guard'

/**
 * Container domain service (§6).
 *
 * Lifecycle actions that merely change run state are frictionless. Anything that destroys
 * a container or its data is not reachable from here directly — it is only ever *proposed*
 * to the DangerGuard, which owns the actual engine call (§7).
 */

/* ------------------------------------------------------------------ raw shapes */

export interface RawPort {
  PrivatePort?: number
  PublicPort?: number
  Type?: string
  IP?: string
}

export interface RawMount {
  Type?: string
  Name?: string
  Source?: string
  Destination?: string
  RW?: boolean
}

export interface RawContainer {
  Id?: string
  Names?: string[] | null
  Image?: string
  ImageID?: string
  Command?: string
  Created?: number
  State?: string
  Status?: string
  Ports?: RawPort[] | null
  Mounts?: RawMount[] | null
  Labels?: Record<string, string> | null
  NetworkSettings?: { Networks?: Record<string, unknown> | null } | null
}

export interface RawInspect {
  Id?: string
  Name?: string
  Created?: string
  Platform?: string
  RestartCount?: number
  Config?: {
    Image?: string
    Cmd?: string[] | null
    Env?: string[] | null
    Labels?: Record<string, string> | null
  } | null
  Image?: string
  State?: {
    Status?: string
    ExitCode?: number
    OOMKilled?: boolean
    StartedAt?: string
    FinishedAt?: string
    Health?: { Status?: string } | null
  } | null
  Mounts?: RawMount[] | null
  NetworkSettings?: {
    Networks?: Record<string, unknown> | null
    /** `{"80/tcp": [{ HostIp, HostPort }], "443/tcp": null}` — null means unpublished. */
    Ports?: Record<string, { HostIp?: string; HostPort?: string }[] | null> | null
  } | null
}

/* ---------------------------------------------------------------------- mappers */

const CONTAINER_STATES: ReadonlySet<string> = new Set([
  'created',
  'running',
  'paused',
  'restarting',
  'removing',
  'exited',
  'dead'
])

export function toState(raw: string | undefined): ContainerState {
  const value = (raw ?? '').toLowerCase()
  return CONTAINER_STATES.has(value) ? (value as ContainerState) : 'exited'
}

/**
 * The list endpoint has no health field, so it is read out of the status text the engine
 * renders, e.g. "Up 2 hours (unhealthy)". Inspect reports it properly and is preferred.
 */
export function healthFromStatus(status: string | undefined): ContainerHealth {
  if (status === undefined) return 'none'
  if (status.includes('(healthy)')) return 'healthy'
  if (status.includes('(unhealthy)')) return 'unhealthy'
  if (status.includes('(health: starting)')) return 'starting'
  return 'none'
}

function toHealth(raw: string | undefined): ContainerHealth {
  switch (raw) {
    case 'healthy':
      return 'healthy'
    case 'unhealthy':
      return 'unhealthy'
    case 'starting':
      return 'starting'
    default:
      return 'none'
  }
}

const PROTOCOLS: ReadonlySet<string> = new Set(['tcp', 'udp', 'sctp'])

function toPort(raw: RawPort): PortMapping | undefined {
  if (typeof raw.PrivatePort !== 'number') return undefined
  const protocol = (raw.Type ?? 'tcp').toLowerCase()

  return {
    privatePort: raw.PrivatePort,
    protocol: PROTOCOLS.has(protocol) ? (protocol as PortMapping['protocol']) : 'tcp',
    ...(typeof raw.PublicPort === 'number' ? { publicPort: raw.PublicPort } : {}),
    ...(raw.IP !== undefined && raw.IP.length > 0 ? { hostIp: raw.IP } : {})
  }
}

/**
 * Collapses the duplicate the engine reports when a port is published on both IPv4 and
 * IPv6: two entries that differ only by host IP are one published port to the operator,
 * and showing "8080→80/tcp" twice reads as a mistake in the UI.
 */
export function dedupePorts(ports: readonly PortMapping[]): PortMapping[] {
  const seen = new Map<string, PortMapping>()

  for (const port of ports) {
    const key = `${port.publicPort ?? ''}:${port.privatePort}/${port.protocol}`
    if (!seen.has(key)) seen.set(key, port)
  }

  return [...seen.values()]
}

/**
 * Maps inspect's port bindings, which use a different shape from the list endpoint: keys
 * like `80/tcp` with an array of host bindings, or null when the port is exposed but not
 * published.
 */
export function toInspectPorts(
  raw: Record<string, { HostIp?: string; HostPort?: string }[] | null> | null | undefined
): PortMapping[] {
  const ports: PortMapping[] = []

  for (const [key, bindings] of Object.entries(raw ?? {})) {
    const [portText, protocolText = 'tcp'] = key.split('/')
    const privatePort = Number.parseInt(portText ?? '', 10)
    if (!Number.isFinite(privatePort)) continue

    const protocol = PROTOCOLS.has(protocolText) ? (protocolText as PortMapping['protocol']) : 'tcp'

    if (bindings === null || bindings === undefined || bindings.length === 0) {
      // Exposed but not published: still worth showing, since it says what the image opens.
      ports.push({ privatePort, protocol })
      continue
    }

    for (const binding of bindings) {
      const publicPort = Number.parseInt(binding.HostPort ?? '', 10)
      ports.push({
        privatePort,
        protocol,
        ...(Number.isFinite(publicPort) ? { publicPort } : {}),
        ...(binding.HostIp !== undefined && binding.HostIp.length > 0
          ? { hostIp: binding.HostIp }
          : {})
      })
    }
  }

  return dedupePorts(ports)
}

function toMount(raw: RawMount): MountSummary {
  return {
    type: raw.Type ?? 'unknown',
    source: raw.Source ?? '',
    destination: raw.Destination ?? '',
    readOnly: raw.RW === false,
    ...(raw.Name !== undefined && raw.Name.length > 0 ? { name: raw.Name } : {})
  }
}

/** A named volume or bind mount means real data is at stake when removing (§7). */
function carriesData(mounts: readonly MountSummary[]): boolean {
  return mounts.some((mount) => mount.type === 'volume' || mount.type === 'bind')
}

export function toComposeRef(
  labels: Record<string, string> | null | undefined
): ComposeRef | undefined {
  const project = labels?.['com.docker.compose.project']
  const service = labels?.['com.docker.compose.service']
  if (project === undefined || service === undefined) return undefined
  return { project, service }
}

/** The engine returns names with a leading slash; the UI never shows that. */
function primaryName(names: string[] | null | undefined, fallbackId: string): string {
  const first = names?.[0]
  if (first === undefined || first.length === 0) return fallbackId.slice(0, 12)
  return first.startsWith('/') ? first.slice(1) : first
}

export function mapContainer(raw: RawContainer): ContainerSummary {
  const id = raw.Id ?? ''
  const mounts = (raw.Mounts ?? []).map(toMount)
  const ports = dedupePorts(
    (raw.Ports ?? []).map(toPort).filter((p): p is PortMapping => p !== undefined)
  )
  const compose = toComposeRef(raw.Labels)

  return {
    id,
    shortId: id.slice(0, 12),
    name: primaryName(raw.Names, id),
    image: raw.Image ?? 'unknown',
    imageId: raw.ImageID ?? '',
    command: raw.Command ?? '',
    // The list endpoint reports seconds; the app works in milliseconds throughout.
    createdAtMs: typeof raw.Created === 'number' ? raw.Created * 1000 : 0,
    state: toState(raw.State),
    statusText: raw.Status ?? '',
    health: healthFromStatus(raw.Status),
    ports,
    mounts,
    networks: Object.keys(raw.NetworkSettings?.Networks ?? {}),
    ...(compose !== undefined ? { compose } : {}),
    hasNamedVolumes: carriesData(mounts)
  }
}

function parseTime(value: string | undefined): number | undefined {
  if (value === undefined || value.length === 0) return undefined
  const parsed = Date.parse(value)
  if (Number.isNaN(parsed)) return undefined
  // The engine uses a zero timestamp for "never", which is noise rather than a date.
  return parsed <= 0 ? undefined : parsed
}

/** Splits `KEY=value` but keeps only the key — values are treated as secret (§8). */
function envNames(env: string[] | null | undefined): readonly string[] {
  return (env ?? []).map((entry) => {
    const index = entry.indexOf('=')
    return index === -1 ? entry : entry.slice(0, index)
  })
}

export function mapInspect(raw: RawInspect): ContainerDetail {
  const id = raw.Id ?? ''
  const mounts = (raw.Mounts ?? []).map(toMount)
  const compose = toComposeRef(raw.Config?.Labels)
  const state = toState(raw.State?.Status)
  const name = raw.Name ?? ''

  return {
    id,
    shortId: id.slice(0, 12),
    name: name.startsWith('/') ? name.slice(1) : name,
    image: raw.Config?.Image ?? 'unknown',
    imageId: raw.Image ?? '',
    command: (raw.Config?.Cmd ?? []).join(' '),
    createdAtMs: parseTime(raw.Created) ?? 0,
    state,
    statusText: raw.State?.Status ?? '',
    health: toHealth(raw.State?.Health?.Status),
    ports: toInspectPorts(raw.NetworkSettings?.Ports),
    mounts,
    networks: Object.keys(raw.NetworkSettings?.Networks ?? {}),
    ...(compose !== undefined ? { compose } : {}),
    hasNamedVolumes: carriesData(mounts),
    restartCount: raw.RestartCount ?? 0,
    platform: raw.Platform ?? 'unknown',
    startedAtMs: parseTime(raw.State?.StartedAt),
    finishedAtMs: parseTime(raw.State?.FinishedAt),
    exitCode: raw.State?.ExitCode,
    oomKilled: raw.State?.OOMKilled === true,
    envNames: envNames(raw.Config?.Env)
  }
}

/**
 * States that mean "this container is not doing anything".
 *
 * `paused` and `restarting` are deliberately absent: both still hold a live process.
 */
const STOPPED_STATES: ReadonlySet<ContainerState> = new Set<ContainerState>([
  'created',
  'exited',
  'dead'
])

/** One definition of "safe to sweep", shared by the container prune and the system prune. */
export function isPrunableContainer(container: ContainerSummary): boolean {
  return STOPPED_STATES.has(container.state)
}

/* --------------------------------------------------------------------- service */

export interface ContainerRemoveRequest {
  readonly ids: readonly string[]
  readonly force: boolean
  readonly removeVolumes: boolean
}

export interface ContainerKillRequest {
  readonly ids: readonly string[]
}

function describeTarget(container: ContainerSummary, destroysData: boolean): DangerTarget {
  return {
    id: container.id,
    label: container.name,
    detail: container.image,
    destroysData
  }
}

export function createContainerService(guard: DangerGuard) {
  async function list(handle: EngineHandle): Promise<Result<ContainerSummary[], DockerError>> {
    try {
      // `all` so stopped containers are visible; the engine stays the source of truth for
      // what exists, and the UI decides what to filter.
      const raw = (await handle.client.listContainers({ all: true })) as RawContainer[]
      return ok(raw.map(mapContainer))
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  async function inspect(
    handle: EngineHandle,
    id: string
  ): Promise<Result<ContainerDetail, DockerError>> {
    try {
      const raw = (await handle.client.getContainer(id).inspect()) as RawInspect
      return ok(mapInspect(raw))
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  /** Run-state changes only. Nothing here loses data, so nothing here is gated (§7). */
  async function act(
    handle: EngineHandle,
    action: ContainerAction
  ): Promise<Result<void, DockerError>> {
    try {
      const container = handle.client.getContainer(action.id)
      switch (action.kind) {
        case 'start':
          await container.start()
          break
        case 'stop':
          await container.stop()
          break
        case 'restart':
          await container.restart()
          break
        case 'pause':
          await container.pause()
          break
        case 'unpause':
          await container.unpause()
          break
        case 'rename':
          await container.rename({ name: action.name })
          break
      }
      return ok(undefined)
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  /**
   * Builds a removal plan. The engine call lives inside the executor, which only the
   * guard can invoke — there is deliberately no `remove()` exported from this service.
   */
  function proposeRemove(
    handle: EngineHandle,
    request: ContainerRemoveRequest,
    known: readonly ContainerSummary[]
  ): DangerPlan {
    const selected = known.filter((c) => request.ids.includes(c.id))
    const running = selected.filter((c) => c.state === 'running' || c.state === 'paused')
    const withData = selected.filter((c) => c.hasNamedVolumes)

    const targets = selected.map((container) =>
      describeTarget(container, request.removeVolumes && container.hasNamedVolumes)
    )

    return guard.propose(
      {
        kind: 'container.remove',
        targets,
        summaryKey: request.removeVolumes
          ? 'danger.container.removeWithVolumes'
          : 'danger.container.remove',
        summaryParams: {
          count: selected.length,
          running: running.length,
          withData: withData.length
        }
      },
      async () => {
        const succeeded: string[] = []
        const failed: { id: string; messageKey: string }[] = []

        for (const container of selected) {
          try {
            await handle.client
              .getContainer(container.id)
              .remove({ force: request.force, v: request.removeVolumes })
            succeeded.push(container.id)
          } catch (cause) {
            // One failure must not abort the rest; the outcome reports honestly.
            failed.push({ id: container.id, messageKey: toDockerError(cause).messageKey })
          }
        }

        return ok({ kind: 'container.remove' as const, succeeded, failed })
      }
    )
  }

  /**
   * Killing is gated too: it terminates a process abruptly and can lose in-flight work,
   * which is exactly the class of surprise §7 exists to prevent.
   */
  function proposeKill(
    handle: EngineHandle,
    request: ContainerKillRequest,
    known: readonly ContainerSummary[]
  ): DangerPlan {
    const selected = known.filter((c) => request.ids.includes(c.id))

    return guard.propose(
      {
        kind: 'container.kill',
        // A kill destroys no stored data — it ends a process. Saying otherwise would be
        // the over-warning §7 explicitly cautions against.
        targets: selected.map((container) => describeTarget(container, false)),
        summaryKey: 'danger.container.kill',
        summaryParams: { count: selected.length }
      },
      async () => {
        const succeeded: string[] = []
        const failed: { id: string; messageKey: string }[] = []

        for (const container of selected) {
          try {
            await handle.client.getContainer(container.id).kill()
            succeeded.push(container.id)
          } catch (cause) {
            failed.push({ id: container.id, messageKey: toDockerError(cause).messageKey })
          }
        }

        return ok({ kind: 'container.kill' as const, succeeded, failed })
      }
    )
  }

  /**
   * Builds a plan to remove every stopped container.
   *
   * Only genuinely stopped states are eligible. A paused container still holds a running
   * process and a restarting one is mid-recovery; sweeping either as "not running" would
   * kill work the operator never offered up.
   *
   * Named volumes are left alone, so a database's data survives its container being swept.
   * The container's own writable layer does not, which the confirmation says outright.
   */
  function proposePrune(handle: EngineHandle, known: readonly ContainerSummary[]): DangerPlan {
    const eligible = known.filter(isPrunableContainer)
    const withVolumes = eligible.filter((container) => container.hasNamedVolumes)

    return guard.propose(
      {
        kind: 'container.prune',
        targets: eligible.map((container) => describeTarget(container, false)),
        summaryKey: 'danger.container.prune',
        summaryParams: { count: eligible.length, withVolumes: withVolumes.length }
      },
      async () => {
        const succeeded: string[] = []
        const failed: { id: string; messageKey: string }[] = []

        for (const container of eligible) {
          try {
            // Never forced and never with volumes: a container that started up again
            // between the plan and the confirmation must fail loudly, and a sweep is not
            // permission to delete anyone's data (§7).
            await handle.client.getContainer(container.id).remove({ force: false, v: false })
            succeeded.push(container.id)
          } catch (cause) {
            failed.push({ id: container.id, messageKey: toDockerError(cause).messageKey })
          }
        }

        return ok({ kind: 'container.prune' as const, succeeded, failed })
      }
    )
  }

  return { list, inspect, act, proposeRemove, proposePrune, proposeKill }
}

export type ContainerService = ReturnType<typeof createContainerService>
