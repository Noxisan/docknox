import { IPC_CHANNELS } from '@shared/ipc-contract'
import type { DangerGuard } from '../docker/guard/danger-guard'
import { registerHandler } from './register'

/**
 * The confirmation channel (§7).
 *
 * This is the only route by which any destructive executor in the app can run, and it
 * carries nothing but a token — the operation itself was fixed when the plan was made, so
 * a confirmation cannot be redirected at a different target after the fact.
 */
export function registerDangerHandlers(guard: DangerGuard): void {
  registerHandler(IPC_CHANNELS.DANGER_CONFIRM, ({ token }) => guard.confirm(token))

  registerHandler(IPC_CHANNELS.DANGER_CANCEL, ({ token }) => {
    guard.cancel(token)
  })
}
