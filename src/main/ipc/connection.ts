import { IPC_CHANNELS } from '@shared/ipc-contract'
import type { ConnectionManager } from '../docker/connection'
import { registerHandler } from './register'

export function registerConnectionHandlers(manager: ConnectionManager): void {
  registerHandler(IPC_CHANNELS.CONNECTION_STATUS, () => manager.getState())

  registerHandler(IPC_CHANNELS.CONNECTION_LIST_CONTEXTS, () => manager.listContexts())

  // Connecting is always driven by an explicit user choice from the renderer (§7).
  registerHandler(IPC_CHANNELS.CONNECTION_CONNECT, ({ contextId }) => manager.connect(contextId))

  registerHandler(IPC_CHANNELS.CONNECTION_DISCONNECT, () => manager.disconnect())
}
