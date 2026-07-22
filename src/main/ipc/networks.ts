import { IPC_CHANNELS } from '@shared/ipc-contract'
import type { DangerPlan } from '@shared/types/danger'
import type { DockerError } from '@shared/types/docker-error'
import type { NetworkSummary } from '@shared/types/network'
import { err, ok, type Result } from '@shared/types/result'
import type { ConnectionManager, EngineHandle } from '../docker/connection'
import type { NetworkService } from '../docker/networks'
import { registerHandler } from './register'

/**
 * Network IPC (§7). Plans only — the removal itself lives behind the danger channel.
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
  service: NetworkService,
  build: (handle: EngineHandle, known: readonly NetworkSummary[]) => DangerPlan
): Promise<Result<DangerPlan, DockerError>> {
  return withHandle(manager, async (handle) => {
    const listed = await service.list(handle)
    if (!listed.ok) return err(listed.error)
    return ok(build(handle, listed.value))
  })
}

export function registerNetworkHandlers(manager: ConnectionManager, service: NetworkService): void {
  registerHandler(IPC_CHANNELS.NETWORKS_LIST, () => withHandle(manager, (h) => service.list(h)))

  registerHandler(IPC_CHANNELS.NETWORKS_CREATE, ({ name, internal }) =>
    withHandle(manager, (h) => service.create(h, { name, internal }))
  )

  registerHandler(IPC_CHANNELS.NETWORKS_CONNECT, ({ networkId, containerId }) =>
    withHandle(manager, (h) => service.connect(h, { networkId, containerId }))
  )

  registerHandler(IPC_CHANNELS.NETWORKS_DISCONNECT, ({ networkId, containerId }) =>
    withHandle(manager, (h) => service.disconnect(h, { networkId, containerId }))
  )

  registerHandler(IPC_CHANNELS.NETWORKS_REQUEST_REMOVE, ({ ids }) =>
    planFrom(manager, service, (handle, known) => service.proposeRemove(handle, { ids }, known))
  )

  registerHandler(IPC_CHANNELS.NETWORKS_REQUEST_PRUNE, () =>
    planFrom(manager, service, (handle, known) => service.proposePrune(handle, known))
  )
}
