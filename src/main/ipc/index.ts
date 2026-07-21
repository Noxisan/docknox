import type { ConnectionManager } from '../docker/connection'
import type { ContainerService } from '../docker/containers'
import type { ImageService } from '../docker/images'
import type { StackService_ } from '../docker/stacks'
import type { ComposeService_ } from '../docker/compose'
import type { NetworkService } from '../docker/networks'
import type { VolumeService } from '../docker/volumes'
import type { DangerGuard } from '../docker/guard/danger-guard'
import type { StreamHub } from '../streams/hub'
import { registerConnectionHandlers } from './connection'
import { registerContainerHandlers } from './containers'
import { registerDangerHandlers } from './danger'
import { registerImageHandlers } from './images'
import { registerStackHandlers } from './stacks'
import { registerComposeHandlers } from './compose'
import { registerNetworkHandlers } from './networks'
import { registerVolumeHandlers } from './volumes'
import { registerStreamHandlers } from './streams'
import { registerSystemHandlers } from './system'

export { removeAllHandlers } from './register'

export interface IpcDependencies {
  readonly manager: ConnectionManager
  readonly containers: ContainerService
  readonly images: ImageService
  readonly compose: ComposeService_
  readonly networks: NetworkService
  readonly volumes: VolumeService
  readonly stacks: StackService_
  readonly guard: DangerGuard
  readonly hub: StreamHub
}

export function registerIpcHandlers({
  manager,
  containers,
  images,
  compose,
  networks,
  volumes,
  stacks,
  guard,
  hub
}: IpcDependencies): void {
  registerConnectionHandlers(manager)
  registerSystemHandlers(manager)
  registerContainerHandlers(manager, containers)
  registerImageHandlers(manager, images)
  registerComposeHandlers(manager, compose)
  registerNetworkHandlers(manager, networks)
  registerVolumeHandlers(manager, volumes)
  registerStackHandlers(manager, stacks)
  registerDangerHandlers(guard)
  registerStreamHandlers(hub)
}
