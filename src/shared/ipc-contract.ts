import { z } from 'zod'
import type { IpcChannel } from './ipc-channels'

export * from './ipc-channels'

/**
 * Request validation for every channel (§8). Main-process only — the preload bridge
 * imports `ipc-channels` instead so the sandboxed bundle stays dependency-free.
 *
 * Objects are strict: an unknown key is a rejection, not something to silently strip.
 */
export const ipcRequestSchemas = {
  'connection:status': z.void(),
  'connection:connect': z.strictObject({ contextId: z.string().min(1).max(200) }),
  'connection:disconnect': z.void(),
  'connection:list-contexts': z.void(),
  'system:info': z.void(),
  'system:version': z.void(),
  'system:disk-usage': z.void()
} as const satisfies Record<IpcChannel, z.ZodType>

export type IpcRequest<C extends IpcChannel> = z.infer<(typeof ipcRequestSchemas)[C]>
