import { IPC_CHANNELS } from '@shared/ipc-contract'
import type { DangerPlan } from '@shared/types/danger'
import type { DockerError } from '@shared/types/docker-error'
import { err, ok, type Result } from '@shared/types/result'
import type { ConnectionManager, EngineHandle } from '../docker/connection'
import type { ComposeService_ } from '../docker/compose'
import { registerHandler } from './register'

/**
 * Compose IPC (§7).
 *
 * Run-state changes go straight through — they lose nothing. `down` only ever returns a
 * plan, because it removes containers and, if asked, the volumes holding the project's data.
 */

async function withHandle<T>(
  manager: ConnectionManager,
  run: (handle: EngineHandle) => Promise<Result<T, DockerError>>
): Promise<Result<T, DockerError>> {
  const handle = manager.requireHandle()
  if (!handle.ok) return err(handle.error)
  return run(handle.value)
}

export function registerComposeHandlers(
  manager: ConnectionManager,
  service: ComposeService_
): void {
  registerHandler(IPC_CHANNELS.COMPOSE_LIST, () => withHandle(manager, (h) => service.list(h)))

  registerHandler(IPC_CHANNELS.COMPOSE_ACT, ({ action }) =>
    withHandle(manager, (h) => service.act(h, action))
  )

  registerHandler(IPC_CHANNELS.COMPOSE_REQUEST_DOWN, ({ project, removeVolumes }) =>
    withHandle(manager, async (handle): Promise<Result<DangerPlan, DockerError>> => {
      // Rebuilt from a fresh snapshot so the plan enumerates what exists now (§7).
      const listed = await service.list(handle)
      if (!listed.ok) return err(listed.error)
      return ok(service.proposeDown(handle, { project, removeVolumes }, listed.value))
    })
  )
}
