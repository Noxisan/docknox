import type { DangerPlan, DangerTarget } from '@shared/types/danger'
import type { DockerError } from '@shared/types/docker-error'
import type {
  NetworkConnectionRequest,
  NetworkCreateRequest,
  NetworkSubnet,
  NetworkSummary
} from '@shared/types/network'
import { err, ok, type Result } from '@shared/types/result'
import type { EngineHandle } from './connection'
import type { RawContainer } from './containers'
import { toDockerError } from './errors'
import type { DangerGuard } from './guard/danger-guard'

/**
 * Network domain service (§6, §7).
 *
 * Removing a network destroys no data, so it is not the same class of decision as a
 * volume — but it does cut connectivity between containers that are still running, which
 * is a surprise worth confirming. The plan therefore names what would be disconnected
 * rather than warning about data loss it would not cause.
 */

/* ------------------------------------------------------------------ raw shapes */

export interface RawNetwork {
  Id?: string
  Name?: string
  Driver?: string
  Scope?: string
  Internal?: boolean
  EnableIPv6?: boolean
  /** RFC3339. */
  Created?: string
  Labels?: Record<string, string> | null
  IPAM?: { Config?: { Subnet?: string; Gateway?: string }[] | null } | null
}

/* ---------------------------------------------------------------------- mappers */

/** Built into the engine and not removable. */
const PREDEFINED: ReadonlySet<string> = new Set(['bridge', 'host', 'none'])

export function isPredefined(name: string): boolean {
  return PREDEFINED.has(name)
}

/** Which containers are attached to each network, taken from the container list. */
export function countNetworkUsage(containers: readonly RawContainer[]): Map<string, string[]> {
  const usage = new Map<string, string[]>()

  for (const container of containers) {
    const name = (container.Names?.[0] ?? container.Id ?? '').replace(/^\//, '')

    for (const network of Object.keys(container.NetworkSettings?.Networks ?? {})) {
      const attached = usage.get(network) ?? []
      if (!attached.includes(name)) attached.push(name)
      usage.set(network, attached)
    }
  }

  return usage
}

function parseCreated(value: string | undefined): number {
  if (value === undefined || value.length === 0) return 0
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? 0 : parsed
}

function toSubnet(raw: { Subnet?: string; Gateway?: string }): NetworkSubnet | undefined {
  if (raw.Subnet === undefined || raw.Subnet.length === 0) return undefined
  return {
    subnet: raw.Subnet,
    gateway: raw.Gateway !== undefined && raw.Gateway.length > 0 ? raw.Gateway : undefined
  }
}

export function mapNetwork(
  raw: RawNetwork,
  usage: ReadonlyMap<string, string[]> = new Map()
): NetworkSummary {
  const id = raw.Id ?? ''
  const name = raw.Name ?? ''
  const attached = usage.get(name) ?? []
  const project = raw.Labels?.['com.docker.compose.project']

  return {
    id,
    shortId: id.slice(0, 12),
    name,
    driver: raw.Driver ?? 'bridge',
    scope: raw.Scope ?? 'local',
    internal: raw.Internal === true,
    ipv6: raw.EnableIPv6 === true,
    createdAtMs: parseCreated(raw.Created),
    subnets: (raw.IPAM?.Config ?? [])
      .map(toSubnet)
      .filter((subnet): subnet is NetworkSubnet => subnet !== undefined),
    attached,
    inUse: attached.length > 0,
    predefined: isPredefined(name),
    ...(project !== undefined ? { compose: project } : {})
  }
}

/** Custom networks with nothing attached — the engine's own three are never eligible. */
export function isPrunableNetwork(network: NetworkSummary): boolean {
  return !network.predefined && !network.inUse
}

/* --------------------------------------------------------------------- service */

export interface NetworkRemoveRequest {
  readonly ids: readonly string[]
}

function describeTarget(network: NetworkSummary): DangerTarget {
  return {
    id: network.id,
    label: network.name,
    detail: network.attached.length > 0 ? network.attached.join(', ') : network.driver,
    // A network holds no data. Claiming otherwise here would dilute the warning that
    // matters on volumes (§7).
    destroysData: false
  }
}

export function createNetworkService(guard: DangerGuard) {
  /**
   * Creates a network and returns it mapped like any other. The engine's create call reports
   * only the new id, so the network is inspected once to fill in the summary — a fresh
   * network has nothing attached. Creating a network destroys nothing (§7), so it is not
   * routed through the guard.
   */
  async function create(
    handle: EngineHandle,
    request: NetworkCreateRequest
  ): Promise<Result<NetworkSummary, DockerError>> {
    try {
      const created = await handle.client.createNetwork({
        Name: request.name,
        Internal: request.internal,
        CheckDuplicate: true
      })
      const raw = (await created.inspect()) as RawNetwork
      return ok(mapNetwork(raw))
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  async function list(handle: EngineHandle): Promise<Result<NetworkSummary[], DockerError>> {
    try {
      const [networks, containers] = await Promise.all([
        handle.client.listNetworks() as Promise<RawNetwork[]>,
        handle.client.listContainers({ all: true }) as Promise<RawContainer[]>
      ])

      const usage = countNetworkUsage(containers)
      return ok(networks.map((raw) => mapNetwork(raw, usage)))
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  async function removeEach(
    handle: EngineHandle,
    networks: readonly NetworkSummary[]
  ): Promise<
    Result<
      {
        kind: 'network.remove'
        succeeded: string[]
        failed: { id: string; messageKey: string }[]
      },
      DockerError
    >
  > {
    const succeeded: string[] = []
    const failed: { id: string; messageKey: string }[] = []

    for (const network of networks) {
      try {
        await handle.client.getNetwork(network.id).remove()
        succeeded.push(network.id)
      } catch (cause) {
        failed.push({ id: network.id, messageKey: toDockerError(cause).messageKey })
      }
    }

    return ok({ kind: 'network.remove' as const, succeeded, failed })
  }

  /**
   * Builds a removal plan.
   *
   * The engine's own networks are filtered out rather than passed through and left to
   * fail: offering to remove `bridge` and then reporting an error is a worse experience
   * than never offering.
   */
  function proposeRemove(
    handle: EngineHandle,
    request: NetworkRemoveRequest,
    known: readonly NetworkSummary[]
  ): DangerPlan {
    const selected = known.filter(
      (network) => request.ids.includes(network.id) && !network.predefined
    )
    const inUse = selected.filter((network) => network.inUse)

    return guard.propose(
      {
        kind: 'network.remove',
        targets: selected.map(describeTarget),
        summaryKey: inUse.length > 0 ? 'danger.network.removeInUse' : 'danger.network.remove',
        summaryParams: {
          count: selected.length,
          inUse: inUse.length,
          containers: inUse.flatMap((network) => network.attached).join(', ')
        }
      },
      () => removeEach(handle, selected)
    )
  }

  /** Sweeps custom networks nothing is attached to, enumerated before they go (§7). */
  function proposePrune(handle: EngineHandle, known: readonly NetworkSummary[]): DangerPlan {
    const eligible = known.filter(isPrunableNetwork)

    return guard.propose(
      {
        kind: 'network.remove',
        targets: eligible.map(describeTarget),
        summaryKey: 'danger.network.prune',
        summaryParams: { count: eligible.length }
      },
      () => removeEach(handle, eligible)
    )
  }

  /**
   * Attaches a container to a network. Reversible and loses no data, so it is frictionless
   * (§7) — the guarded decision is removing the network, which cuts every attachment at once.
   */
  async function connect(
    handle: EngineHandle,
    request: NetworkConnectionRequest
  ): Promise<Result<void, DockerError>> {
    try {
      await handle.client.getNetwork(request.networkId).connect({ Container: request.containerId })
      return ok(undefined)
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  /** Detaches a container from a network. Reversible, so also frictionless (§7). */
  async function disconnect(
    handle: EngineHandle,
    request: NetworkConnectionRequest
  ): Promise<Result<void, DockerError>> {
    try {
      await handle.client
        .getNetwork(request.networkId)
        .disconnect({ Container: request.containerId })
      return ok(undefined)
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  return { list, create, connect, disconnect, proposeRemove, proposePrune }
}

export type NetworkService = ReturnType<typeof createNetworkService>
