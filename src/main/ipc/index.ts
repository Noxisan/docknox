import type { ConnectionManager } from '../docker/connection'
import { registerConnectionHandlers } from './connection'
import { registerSystemHandlers } from './system'

export { removeAllHandlers } from './register'

export function registerIpcHandlers(manager: ConnectionManager): void {
  registerConnectionHandlers(manager)
  registerSystemHandlers(manager)
}
