import { IPC_CHANNELS } from '@shared/ipc-contract'
import type { ContainerSummary } from '@shared/types/container'
import type { DangerPlan } from '@shared/types/danger'
import type { DockerError } from '@shared/types/docker-error'
import { err, ok, type Result } from '@shared/types/result'
import type { ConnectionManager, EngineHandle } from '../docker/connection'
import type { ContainerService } from '../docker/containers'
import { registerHandler } from './register'

/**
 * Container IPC (§7).
 *
 * Note what is absent: there is no remove or kill channel. The renderer can only ask for a
 * *plan*, and plans are executed by the danger channel. That is the structural half of
 * "no destructive Engine call without a valid confirmation".
 */

async function withHandle<T>(
  manager: ConnectionManager,
  run: (handle: EngineHandle) => Promise<Result<T, DockerError>>
): Promise<Result<T, DockerError>> {
  const handle = manager.requireHandle()
  if (!handle.ok) return err(handle.error)
  return run(handle.value)
}

/**
 * Destructive plans are built from a freshly listed snapshot rather than ids the renderer
 * supplies alone, so the confirmation enumerates the engine's current truth — names and
 * data-loss flags the user can actually verify (§7).
 */
async function planFrom(
  manager: ConnectionManager,
  service: ContainerService,
  build: (handle: EngineHandle, known: readonly ContainerSummary[]) => DangerPlan
): Promise<Result<DangerPlan, DockerError>> {
  return withHandle(manager, async (handle) => {
    const listed = await service.list(handle)
    if (!listed.ok) return err(listed.error)
    return ok(build(handle, listed.value))
  })
}

export function registerContainerHandlers(
  manager: ConnectionManager,
  service: ContainerService
): void {
  registerHandler(IPC_CHANNELS.CONTAINERS_LIST, () => withHandle(manager, (h) => service.list(h)))

  registerHandler(IPC_CHANNELS.CONTAINERS_INSPECT, ({ id }) =>
    withHandle(manager, (h) => service.inspect(h, id))
  )

  registerHandler(IPC_CHANNELS.CONTAINERS_ACT, ({ action }) =>
    withHandle(manager, (h) => service.act(h, action))
  )

  registerHandler(IPC_CHANNELS.CONTAINERS_REQUEST_REMOVE, ({ ids, force, removeVolumes }) =>
    planFrom(manager, service, (handle, known) =>
      service.proposeRemove(handle, { ids, force, removeVolumes }, known)
    )
  )

  registerHandler(IPC_CHANNELS.CONTAINERS_REQUEST_PRUNE, () =>
    planFrom(manager, service, (handle, known) => service.proposePrune(handle, known))
  )

  registerHandler(IPC_CHANNELS.CONTAINERS_REQUEST_KILL, ({ ids }) =>
    planFrom(manager, service, (handle, known) => service.proposeKill(handle, { ids }, known))
  )
}
