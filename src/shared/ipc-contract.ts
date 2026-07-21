import { z } from 'zod'
import type { IpcChannel } from './ipc-channels'

export * from './ipc-channels'

/**
 * Request validation for every channel (§8). Main-process only — the preload bridge
 * imports `ipc-channels` instead so the sandboxed bundle stays dependency-free.
 *
 * Objects are strict: an unknown key is a rejection, not something to silently strip.
 */

/** Engine ids and names are opaque to us; bound the length so nothing unbounded arrives. */
const idSchema = z.string().min(1).max(256)

/**
 * A batch has to be finite. Without a cap, a single call could enumerate an unbounded
 * destructive plan, which is exactly what §7 wants impossible.
 */
const idListSchema = z.array(idSchema).min(1).max(500)

const containerActionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('start'), id: idSchema }),
  z.strictObject({ kind: z.literal('stop'), id: idSchema }),
  z.strictObject({ kind: z.literal('restart'), id: idSchema }),
  z.strictObject({ kind: z.literal('pause'), id: idSchema }),
  z.strictObject({ kind: z.literal('unpause'), id: idSchema })
])

const streamRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('events') }),
  z.strictObject({
    kind: z.literal('logs'),
    containerId: idSchema,
    // Replaying an unbounded history would hand the renderer a stall dressed up as a
    // stream; the viewer keeps a comparable window in memory anyway.
    tail: z.number().int().min(0).max(5000)
  })
])

export const ipcRequestSchemas = {
  'connection:status': z.void(),
  'connection:connect': z.strictObject({ contextId: z.string().min(1).max(200) }),
  'connection:disconnect': z.void(),
  'connection:list-contexts': z.void(),

  'system:info': z.void(),
  'system:version': z.void(),
  'system:disk-usage': z.void(),

  'containers:list': z.void(),
  'containers:inspect': z.strictObject({ id: idSchema }),
  'containers:act': z.strictObject({ action: containerActionSchema }),
  'containers:request-remove': z.strictObject({
    ids: idListSchema,
    force: z.boolean(),
    removeVolumes: z.boolean()
  }),
  'containers:request-kill': z.strictObject({ ids: idListSchema }),

  'images:list': z.void(),
  'images:request-remove': z.strictObject({ ids: idListSchema, force: z.boolean() }),
  // The scope names a policy, not a set of ids: the renderer cannot hand the engine an
  // arbitrary deletion list under the cover of a prune.
  'images:request-prune': z.strictObject({ scope: z.enum(['dangling', 'unused']) }),

  // A token is a UUID minted by the guard. Anything else is rejected before it can be
  // looked up, so the guard never even sees a guessed value of another shape.
  'danger:confirm': z.strictObject({ token: z.uuid() }),
  'danger:cancel': z.strictObject({ token: z.uuid() }),

  'streams:subscribe': z.strictObject({
    subscriptionId: z.uuid(),
    request: streamRequestSchema
  }),
  'streams:unsubscribe': z.strictObject({ subscriptionId: z.uuid() })
} as const satisfies Record<IpcChannel, z.ZodType>

export type IpcRequest<C extends IpcChannel> = z.infer<(typeof ipcRequestSchemas)[C]>
