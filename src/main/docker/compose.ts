import type { ComposeAction, ComposeProject, ComposeService } from '@shared/types/compose'
import type { ContainerSummary } from '@shared/types/container'
import type { DangerPlan, DangerTarget } from '@shared/types/danger'
import type { DockerError } from '@shared/types/docker-error'
import type { NetworkSummary } from '@shared/types/network'
import type { VolumeSummary } from '@shared/types/volume'
import { err, ok, type Result } from '@shared/types/result'
import type { EngineHandle } from './connection'
import { mapContainer, type RawContainer } from './containers'
import { toDockerError } from './errors'
import type { DangerGuard } from './guard/danger-guard'
import { mapNetwork, type RawNetwork } from './networks'
import { countNetworkUsage } from './networks'
import { countVolumeUsage, mapVolume, type RawVolume, type RawVolumeList } from './volumes'

/**
 * Compose domain service (§1, §6).
 *
 * There is no compose CLI behind this. A project is reconstructed from the labels the
 * engine already holds, which means docknox shows the same grouping whether the project
 * was started by `docker compose up` or built by the wizard.
 *
 * The consequence worth being honest about: docknox can start, stop, restart and take down
 * what exists, but it cannot bring up a service that has no container, because that
 * information lives in a compose file it deliberately does not read.
 */

/* --------------------------------------------------------------------- grouping */

function toService(container: ContainerSummary): ComposeService {
  return {
    name: container.compose?.service ?? container.name,
    containerId: container.id,
    containerName: container.name,
    image: container.image,
    state: container.state,
    health: container.health,
    ports: container.ports,
    createdAtMs: container.createdAtMs
  }
}

/**
 * Groups everything the engine knows into projects.
 *
 * Pure, so the grouping can be tested against recorded payloads: which containers belong
 * together, and which networks and volumes a `down` would take with them.
 */
export function groupProjects(
  containers: readonly ContainerSummary[],
  networks: readonly NetworkSummary[],
  volumes: readonly VolumeSummary[]
): ComposeProject[] {
  const byProject = new Map<string, ComposeService[]>()

  for (const container of containers) {
    const project = container.compose?.project
    if (project === undefined) continue
    const services = byProject.get(project) ?? []
    services.push(toService(container))
    byProject.set(project, services)
  }

  const projects: ComposeProject[] = []

  for (const [name, services] of byProject) {
    const sorted = [...services].sort((a, b) => a.name.localeCompare(b.name))

    projects.push({
      name,
      services: sorted,
      running: sorted.filter((service) => service.state === 'running').length,
      total: sorted.length,
      createdAtMs: Math.min(...sorted.map((service) => service.createdAtMs)),
      networks: networks.filter((network) => network.compose === name).map((n) => n.name),
      volumes: volumes
        .filter((volume) => volume.compose?.project === name)
        .map((volume) => ({ name: volume.name, inUse: volume.inUse }))
    })
  }

  return projects.sort((a, b) => a.name.localeCompare(b.name))
}

/* --------------------------------------------------------------------- service */

export interface ComposeDownRequest {
  readonly project: string
  /** Takes the project's volumes with it, which is where the data actually dies (§7). */
  readonly removeVolumes: boolean
}

export function createComposeService(guard: DangerGuard) {
  async function snapshot(handle: EngineHandle): Promise<Result<ComposeProject[], DockerError>> {
    try {
      const [rawContainers, rawNetworks, rawVolumes] = await Promise.all([
        handle.client.listContainers({ all: true }) as Promise<RawContainer[]>,
        handle.client.listNetworks() as Promise<RawNetwork[]>,
        handle.client.listVolumes() as Promise<RawVolumeList>
      ])

      const networkUsage = countNetworkUsage(rawContainers)
      const volumeUsage = countVolumeUsage(rawContainers)

      return ok(
        groupProjects(
          rawContainers.map(mapContainer),
          rawNetworks.map((raw) => mapNetwork(raw, networkUsage)),
          (rawVolumes.Volumes ?? []).map((raw: RawVolume) => mapVolume(raw, volumeUsage))
        )
      )
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  /**
   * Applies a run-state change to every container in a project.
   *
   * Nothing here loses data, so none of it is gated. A container that is already in the
   * requested state is skipped rather than reported as a failure — asking a stopped
   * project to stop is a no-op, not an error.
   */
  async function act(
    handle: EngineHandle,
    action: ComposeAction
  ): Promise<Result<void, DockerError>> {
    const projects = await snapshot(handle)
    if (!projects.ok) return err(projects.error)

    const project = projects.value.find((candidate) => candidate.name === action.project)
    if (project === undefined) {
      return err({
        category: 'operation',
        kind: 'not-found',
        messageKey: 'errors.docker.notFound',
        detail: `No compose project "${action.project}"`
      })
    }

    let firstError: DockerError | undefined

    for (const service of project.services) {
      const container = handle.client.getContainer(service.containerId)
      const running = service.state === 'running'

      try {
        if (action.kind === 'start' && !running) await container.start()
        else if (action.kind === 'stop' && running) await container.stop()
        else if (action.kind === 'restart') await container.restart()
      } catch (cause) {
        // One service refusing must not stop the rest of the project from responding.
        firstError ??= toDockerError(cause)
      }
    }

    return firstError === undefined ? ok(undefined) : err(firstError)
  }

  /**
   * Builds a `down` plan.
   *
   * It enumerates every container, network and volume that would go, and marks only the
   * volumes as destroying data — because they are the only part that cannot be rebuilt
   * from the same compose file (§7).
   */
  function proposeDown(
    handle: EngineHandle,
    request: ComposeDownRequest,
    known: readonly ComposeProject[]
  ): DangerPlan {
    const project = known.find((candidate) => candidate.name === request.project)
    const services = project?.services ?? []
    const networks = project?.networks ?? []
    const volumes = request.removeVolumes ? (project?.volumes ?? []) : []

    const targets: DangerTarget[] = [
      ...services.map((service): DangerTarget => ({
        id: service.containerId,
        label: service.containerName,
        detail: service.image,
        destroysData: false
      })),
      ...networks.map((network): DangerTarget => ({
        id: `network:${network}`,
        label: network,
        detail: 'network',
        destroysData: false
      })),
      ...volumes.map((volume): DangerTarget => ({
        id: `volume:${volume.name}`,
        label: volume.name,
        detail: 'volume',
        destroysData: true
      }))
    ]

    return guard.propose(
      {
        kind: 'compose.down',
        targets,
        summaryKey: request.removeVolumes
          ? 'danger.compose.downWithVolumes'
          : 'danger.compose.down',
        summaryParams: {
          project: request.project,
          count: services.length,
          volumes: volumes.length
        }
      },
      async () => {
        const succeeded: string[] = []
        const failed: { id: string; messageKey: string }[] = []

        // Containers first: a network cannot be removed while endpoints are attached, and
        // a volume cannot be removed while a container references it.
        for (const service of services) {
          try {
            await handle.client.getContainer(service.containerId).remove({ force: true, v: false })
            succeeded.push(service.containerId)
          } catch (cause) {
            failed.push({ id: service.containerId, messageKey: toDockerError(cause).messageKey })
          }
        }

        for (const network of networks) {
          try {
            await handle.client.getNetwork(network).remove()
            succeeded.push(`network:${network}`)
          } catch (cause) {
            failed.push({
              id: `network:${network}`,
              messageKey: toDockerError(cause).messageKey
            })
          }
        }

        for (const volume of volumes) {
          try {
            await handle.client.getVolume(volume.name).remove({})
            succeeded.push(`volume:${volume.name}`)
          } catch (cause) {
            failed.push({
              id: `volume:${volume.name}`,
              messageKey: toDockerError(cause).messageKey
            })
          }
        }

        return ok({ kind: 'compose.down' as const, succeeded, failed })
      }
    )
  }

  return { list: snapshot, act, proposeDown }
}

export type ComposeService_ = ReturnType<typeof createComposeService>
