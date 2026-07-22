import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc-contract'
import type { DangerPlan } from '@shared/types/danger'
import type { DockerError } from '@shared/types/docker-error'
import type { ImageSummary } from '@shared/types/image'
import { err, ok, type Result } from '@shared/types/result'
import type { ConnectionManager, EngineHandle } from '../docker/connection'
import type { ImageService } from '../docker/images'
import { registerHandler } from './register'

/**
 * Image IPC (§7).
 *
 * As with containers, there is no remove or prune channel — only channels that ask for a
 * *plan*. The engine calls live inside the plan's executor, which nothing but the danger
 * channel can reach.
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
 * Plans are built from a freshly listed snapshot rather than from ids alone, so the
 * confirmation enumerates the engine's current truth — including whether each image is
 * still in use and whether a registry could hand it back (§7).
 */
async function planFrom(
  manager: ConnectionManager,
  service: ImageService,
  build: (handle: EngineHandle, known: readonly ImageSummary[]) => DangerPlan
): Promise<Result<DangerPlan, DockerError>> {
  return withHandle(manager, async (handle) => {
    const listed = await service.list(handle)
    if (!listed.ok) return err(listed.error)
    return ok(build(handle, listed.value))
  })
}

export function registerImageHandlers(manager: ConnectionManager, service: ImageService): void {
  registerHandler(IPC_CHANNELS.IMAGES_LIST, () => withHandle(manager, (h) => service.list(h)))

  registerHandler(IPC_CHANNELS.IMAGES_PULL, ({ reference }, event) =>
    withHandle(manager, (handle) =>
      service.pull(handle, reference, (ratio) => {
        // Straight back to the window that asked, never broadcast.
        if (!event.sender.isDestroyed()) {
          event.sender.send(IPC_EVENTS.IMAGE_PULL_PROGRESS, { reference, ratio })
        }
      })
    )
  )

  registerHandler(IPC_CHANNELS.IMAGES_TAG, ({ imageId, reference }) =>
    withHandle(manager, (h) => service.tag(h, { imageId, reference }))
  )

  registerHandler(IPC_CHANNELS.IMAGES_HISTORY, ({ imageId }) =>
    withHandle(manager, (h) => service.history(h, imageId))
  )

  registerHandler(IPC_CHANNELS.IMAGES_REQUEST_REMOVE, ({ ids, force }) =>
    planFrom(manager, service, (handle, known) =>
      service.proposeRemove(handle, { ids, force }, known)
    )
  )

  registerHandler(IPC_CHANNELS.IMAGES_REQUEST_PRUNE, ({ scope }) =>
    planFrom(manager, service, (handle, known) => service.proposePrune(handle, scope, known))
  )
}
