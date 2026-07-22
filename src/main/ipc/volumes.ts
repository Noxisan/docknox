import { IPC_CHANNELS } from '@shared/ipc-contract'
import type { DangerPlan } from '@shared/types/danger'
import type { DockerError } from '@shared/types/docker-error'
import type { VolumeSummary } from '@shared/types/volume'
import { err, ok, type Result } from '@shared/types/result'
import type { ConnectionManager, EngineHandle } from '../docker/connection'
import type { VolumeService } from '../docker/volumes'
import { registerHandler } from './register'

/**
 * Volume IPC (§7).
 *
 * Same shape as containers and images: the renderer can ask for a plan, never for a
 * removal. Plans are rebuilt from a fresh listing so the confirmation names the containers
 * that are using a volume *now*, not when the page last loaded.
 */

async function withHandle<T>(
  manager: ConnectionManager,
  run: (handle: EngineHandle) => Promise<Result<T, DockerError>>
): Promise<Result<T, DockerError>> {
  const handle = manager.requireHandle()
  if (!handle.ok) return err(handle.error)
  return run(handle.value)
}

async function planFrom(
  manager: ConnectionManager,
  service: VolumeService,
  build: (handle: EngineHandle, known: readonly VolumeSummary[]) => DangerPlan
): Promise<Result<DangerPlan, DockerError>> {
  return withHandle(manager, async (handle) => {
    const listed = await service.list(handle)
    if (!listed.ok) return err(listed.error)
    return ok(build(handle, listed.value))
  })
}

export function registerVolumeHandlers(manager: ConnectionManager, service: VolumeService): void {
  registerHandler(IPC_CHANNELS.VOLUMES_LIST, () => withHandle(manager, (h) => service.list(h)))

  registerHandler(IPC_CHANNELS.VOLUMES_CREATE, ({ name }) =>
    withHandle(manager, (h) => service.create(h, { name }))
  )

  registerHandler(IPC_CHANNELS.VOLUMES_REQUEST_REMOVE, ({ names }) =>
    planFrom(manager, service, (handle, known) => service.proposeRemove(handle, { names }, known))
  )

  registerHandler(IPC_CHANNELS.VOLUMES_REQUEST_PRUNE, ({ scope }) =>
    planFrom(manager, service, (handle, known) => service.proposePrune(handle, scope, known))
  )
}
