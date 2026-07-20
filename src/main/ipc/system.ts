import { IPC_CHANNELS } from '@shared/ipc-contract'
import type { DockerError } from '@shared/types/docker-error'
import { err, type Result } from '@shared/types/result'
import type { ConnectionManager } from '../docker/connection'
import { systemService } from '../docker/system'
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

export function registerSystemHandlers(manager: ConnectionManager): void {
  registerHandler(IPC_CHANNELS.SYSTEM_INFO, () => withHandle(manager, (h) => systemService.info(h)))
  registerHandler(IPC_CHANNELS.SYSTEM_VERSION, () =>
    withHandle(manager, (h) => systemService.version(h))
  )
  registerHandler(IPC_CHANNELS.SYSTEM_DISK_USAGE, () =>
    withHandle(manager, (h) => systemService.diskUsage(h))
  )
}
