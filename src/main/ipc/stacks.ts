import type { WebContents } from 'electron'
import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc-contract'
import type { DockerError } from '@shared/types/docker-error'
import type { StackProgress, StackResult } from '@shared/types/stack'
import { err, type Result } from '@shared/types/result'
import type { ConnectionManager } from '../docker/connection'
import { searchHub } from '../docker/hub'
import type { StackService_ } from '../docker/stacks'
import { registerHandler } from './register'

/**
 * Wizard IPC (§7, §8).
 *
 * Creating a stack is not gated by the DangerGuard: it destroys nothing, and the wizard's
 * review step is itself the explicit intent §7 asks for. What *is* enforced here is that
 * the engine only ever sees a blueprint that passed the contract schema, and that progress
 * goes back to the window that asked — never broadcast.
 */
export function registerStackHandlers(manager: ConnectionManager, stacks: StackService_): void {
  registerHandler(IPC_CHANNELS.STACKS_CREATE, async ({ blueprint }, event) => {
    const handle = manager.requireHandle()
    if (!handle.ok) return err(handle.error) as Result<StackResult, DockerError>

    const sender: WebContents = event.sender
    const report = (progress: StackProgress): void => {
      if (!sender.isDestroyed()) sender.send(IPC_EVENTS.STACK_PROGRESS, progress)
    }

    return stacks.create(handle.value, blueprint, report)
  })

  registerHandler(IPC_CHANNELS.HUB_SEARCH, ({ query }) => searchHub(query))
}
