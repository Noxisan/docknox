import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import {
  ipcRequestSchemas,
  type IpcChannel,
  type IpcRequest,
  type IpcResponse
} from '@shared/ipc-contract'

/**
 * The one place an IPC handler may be registered (§8).
 *
 * Every payload is validated against the contract schema before any handler body runs, and
 * a channel with no schema cannot be registered at all. Malformed input is rejected rather
 * than coerced — a renderer sending an unexpected shape is a bug or an attack, never
 * something to best-effort interpret.
 */

export type IpcHandler<C extends IpcChannel> = (
  payload: IpcRequest<C>,
  event: IpcMainInvokeEvent
) => Promise<IpcResponse<C>> | IpcResponse<C>

export class IpcValidationError extends Error {
  constructor(channel: string, issues: string) {
    super(`Rejected malformed IPC payload on "${channel}": ${issues}`)
    this.name = 'IpcValidationError'
  }
}

export function registerHandler<C extends IpcChannel>(channel: C, handler: IpcHandler<C>): void {
  const schema = ipcRequestSchemas[channel]

  ipcMain.handle(channel, async (event, rawPayload: unknown) => {
    const parsed = schema.safeParse(rawPayload)
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
        .join('; ')
      // Surfaced to the caller as a rejected promise; the payload itself is never logged,
      // since it may carry values the user would not want in a log file (§8).
      throw new IpcValidationError(channel, issues)
    }
    return handler(parsed.data as IpcRequest<C>, event)
  })
}

export function removeAllHandlers(): void {
  for (const channel of Object.keys(ipcRequestSchemas)) {
    ipcMain.removeHandler(channel)
  }
}
