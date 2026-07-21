import { IPC_CHANNELS } from '@shared/ipc-contract'
import type { DockerError } from '@shared/types/docker-error'
import { err, type Result } from '@shared/types/result'
import type { DangerPlan } from '@shared/types/danger'
import { ok } from '@shared/types/result'
import type { ConnectionManager } from '../docker/connection'
import type { ContainerService } from '../docker/containers'
import type { DangerGuard } from '../docker/guard/danger-guard'
import type { ImageService } from '../docker/images'
import type { NetworkService } from '../docker/networks'
import { systemService } from '../docker/system'
import { proposeSystemPrune } from '../docker/system-prune'
import { registerHandler } from './register'

/**
 * Runs a system query against the live handle, or reports the connection error as a value.
 * Nothing here throws across the boundary (§6).
 */
async function withHandle<T>(
  manager: ConnectionManager,
  run: (handle: Parameters<typeof systemService.info>[0]) => Promise<Result<T, DockerError>>
): Promise<Result<T, DockerError>> {
  const handle = manager.requireHandle()
  if (!handle.ok) return err(handle.error)
  return run(handle.value)
}

export interface SystemPruneDependencies {
  readonly guard: DangerGuard
  readonly containers: ContainerService
  readonly images: ImageService
  readonly networks: NetworkService
}

export function registerSystemHandlers(
  manager: ConnectionManager,
  prune: SystemPruneDependencies
): void {
  registerHandler(IPC_CHANNELS.SYSTEM_INFO, () => withHandle(manager, (h) => systemService.info(h)))
  registerHandler(IPC_CHANNELS.SYSTEM_VERSION, () =>
    withHandle(manager, (h) => systemService.version(h))
  )
  registerHandler(IPC_CHANNELS.SYSTEM_DISK_USAGE, () =>
    withHandle(manager, (h) => systemService.diskUsage(h))
  )

  registerHandler(IPC_CHANNELS.SYSTEM_REQUEST_PRUNE, () =>
    withHandle(manager, async (handle): Promise<Result<DangerPlan, DockerError>> => {
      // Built from a fresh reading of all three resources, so the plan enumerates what
      // exists now rather than whatever a page last happened to load (§7).
      const [containers, images, networks] = await Promise.all([
        prune.containers.list(handle),
        prune.images.list(handle),
        prune.networks.list(handle)
      ])

      if (!containers.ok) return err(containers.error)
      if (!images.ok) return err(images.error)
      if (!networks.ok) return err(networks.error)

      return ok(
        proposeSystemPrune(prune.guard, handle, {
          containers: containers.value,
          images: images.value,
          networks: networks.value
        })
      )
    })
  )
}
