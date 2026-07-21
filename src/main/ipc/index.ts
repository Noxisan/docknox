import type { ConnectionManager } from '../docker/connection'
import type { ContainerService } from '../docker/containers'
import type { ImageService } from '../docker/images'
import type { DangerGuard } from '../docker/guard/danger-guard'
import type { StreamHub } from '../streams/hub'
import { registerConnectionHandlers } from './connection'
import { registerContainerHandlers } from './containers'
import { registerDangerHandlers } from './danger'
import { registerImageHandlers } from './images'
import { registerStreamHandlers } from './streams'
import { registerSystemHandlers } from './system'

export { removeAllHandlers } from './register'

export interface IpcDependencies {
  readonly manager: ConnectionManager
  readonly containers: ContainerService
  readonly images: ImageService
  readonly guard: DangerGuard
  readonly hub: StreamHub
}

export function registerIpcHandlers({
  manager,
  containers,
  images,
  guard,
  hub
}: IpcDependencies): void {
  registerConnectionHandlers(manager)
  registerSystemHandlers(manager)
  registerContainerHandlers(manager, containers)
  registerImageHandlers(manager, images)
  registerDangerHandlers(guard)
  registerStreamHandlers(hub)
}
