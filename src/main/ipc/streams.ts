import { IPC_CHANNELS } from '@shared/ipc-contract'
import type { StreamHub } from '../streams/hub'
import { registerHandler } from './register'

export function registerStreamHandlers(hub: StreamHub): void {
  registerHandler(IPC_CHANNELS.STREAMS_SUBSCRIBE, ({ subscriptionId, request }, event) =>
    hub.subscribe(event.sender, subscriptionId, request)
  )

  registerHandler(IPC_CHANNELS.STREAMS_UNSUBSCRIBE, ({ subscriptionId }) => {
    hub.unsubscribe(subscriptionId)
  })
}
