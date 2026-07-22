import { z } from 'zod'
import { CONTAINER_NAME_PATTERN } from './types/container'
import { NETWORK_NAME_PATTERN } from './types/network'
import { VOLUME_NAME_PATTERN } from './types/volume'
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

/** An image reference is a registry path, not a shell string: no whitespace, bounded length. */
const imageReferenceSchema = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._\-/:@]*$/)

const containerActionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('start'), id: idSchema }),
  z.strictObject({ kind: z.literal('stop'), id: idSchema }),
  z.strictObject({ kind: z.literal('restart'), id: idSchema }),
  z.strictObject({ kind: z.literal('pause'), id: idSchema }),
  z.strictObject({ kind: z.literal('unpause'), id: idSchema }),
  z.strictObject({
    kind: z.literal('rename'),
    id: idSchema,
    // The daemon's own name grammar (§8): reject anything it would, before it leaves here.
    name: z.string().min(2).max(255).regex(CONTAINER_NAME_PATTERN)
  })
])

const streamRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('events') }),
  z.strictObject({
    kind: z.literal('logs'),
    containerId: idSchema,
    // Replaying an unbounded history would hand the renderer a stall dressed up as a
    // stream; the viewer keeps a comparable window in memory anyway.
    tail: z.number().int().min(0).max(5000)
  }),
  z.strictObject({ kind: z.literal('stats'), containerId: idSchema }),
  z.strictObject({
    kind: z.literal('exec'),
    containerId: idSchema,
    // Shell paths, never a command line to be split here. Bounded in both length and
    // count so nothing unbounded reaches the engine (§8).
    shells: z.array(z.string().min(1).max(1024)).min(1).max(8),
    cols: z.number().int().min(1).max(1000),
    rows: z.number().int().min(1).max(1000)
  })
])

/**
 * The wizard's blueprint (§7, §8).
 *
 * This schema is the entire boundary between "a form the user filled in" and "containers
 * on their machine", so it is strict about shape and about scale. Names are constrained to
 * what the engine accepts for a Compose project, host ports to real ports, and the whole
 * thing to a size a person could plausibly have reviewed.
 */
const composeNameSchema = z
  .string()
  .min(1)
  .max(63)
  // Same character class the engine enforces for project and container names.
  .regex(/^[a-z0-9][a-z0-9_-]*$/)

const portSchema = z.strictObject({
  containerPort: z.number().int().min(1).max(65535),
  hostPort: z.number().int().min(1).max(65535).optional(),
  protocol: z.enum(['tcp', 'udp'])
})

const envSchema = z.strictObject({
  // Environment names are opaque to docknox but must not be empty or unbounded.
  key: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[A-Za-z_][A-Za-z0-9_.-]*$/),
  value: z.string().max(4096),
  secret: z.boolean().optional()
})

const volumeSchema = z.strictObject({
  name: z
    .string()
    .min(1)
    .max(63)
    .regex(/^[a-z0-9][a-z0-9_-]*$/),
  containerPath: z.string().min(1).max(1024).startsWith('/')
})

const stackServiceSchema = z.strictObject({
  id: composeNameSchema,
  image: z.string().min(1).max(255),
  tag: z.string().min(1).max(128),
  ports: z.array(portSchema).max(20),
  env: z.array(envSchema).max(100),
  volumes: z.array(volumeSchema).max(20),
  dependsOn: z.array(composeNameSchema).max(20),
  restart: z.enum(['no', 'on-failure', 'unless-stopped', 'always']),
  source: z.enum(['catalogue', 'hub'])
})

const blueprintSchema = z
  .strictObject({
    name: composeNameSchema,
    services: z.array(stackServiceSchema).min(1).max(20)
  })
  .refine(
    (blueprint) => new Set(blueprint.services.map((s) => s.id)).size === blueprint.services.length,
    // Duplicate ids would collide on container name and silently create one container
    // instead of two, which is not what the review step showed.
    { message: 'service ids must be unique' }
  )

export const ipcRequestSchemas = {
  'connection:status': z.void(),
  'connection:connect': z.strictObject({ contextId: z.string().min(1).max(200) }),
  'connection:disconnect': z.void(),
  'connection:list-contexts': z.void(),

  'system:info': z.void(),
  'system:version': z.void(),
  'system:disk-usage': z.void(),
  'system:request-prune': z.void(),

  'containers:list': z.void(),
  'containers:inspect': z.strictObject({ id: idSchema }),
  'containers:act': z.strictObject({ action: containerActionSchema }),
  'containers:request-remove': z.strictObject({
    ids: idListSchema,
    force: z.boolean(),
    removeVolumes: z.boolean()
  }),
  'containers:request-prune': z.void(),
  'containers:request-kill': z.strictObject({ ids: idListSchema }),

  'images:list': z.void(),
  // A reference is a registry path, not a shell string: no whitespace, bounded length.
  'images:pull': z.strictObject({ reference: imageReferenceSchema }),
  'images:tag': z.strictObject({ imageId: idSchema, reference: imageReferenceSchema }),
  'images:history': z.strictObject({ imageId: idSchema }),
  'images:request-remove': z.strictObject({ ids: idListSchema, force: z.boolean() }),
  // The scope names a policy, not a set of ids: the renderer cannot hand the engine an
  // arbitrary deletion list under the cover of a prune.
  'images:request-prune': z.strictObject({ scope: z.enum(['dangling', 'unused']) }),

  'window:minimize': z.void(),
  'window:toggle-maximize': z.void(),
  'window:close': z.void(),
  'window:state': z.void(),

  'settings:get': z.void(),
  // Partial on purpose: a caller changing one preference must not have to restate the rest.
  'settings:update': z.strictObject({
    theme: z.enum(['system', 'light', 'dark']).optional(),
    language: z.enum(['system', 'en', 'de']).optional()
  }),

  'compose:list': z.void(),
  'compose:act': z.strictObject({
    action: z.strictObject({
      kind: z.enum(['start', 'stop', 'restart']),
      project: composeNameSchema
    })
  }),
  'compose:request-down': z.strictObject({
    project: composeNameSchema,
    removeVolumes: z.boolean()
  }),

  'networks:list': z.void(),
  'networks:create': z.strictObject({
    // The daemon's own network-name grammar (§8): a bad name is refused here, not at the engine.
    name: z.string().min(2).max(255).regex(NETWORK_NAME_PATTERN),
    internal: z.boolean()
  }),
  'networks:connect': z.strictObject({ networkId: idSchema, containerId: idSchema }),
  'networks:disconnect': z.strictObject({ networkId: idSchema, containerId: idSchema }),
  'networks:request-remove': z.strictObject({ ids: idListSchema }),
  'networks:request-prune': z.void(),

  'volumes:list': z.void(),
  'volumes:create': z.strictObject({
    // The daemon's own volume-name grammar (§8): a bad name is refused here, not at the engine.
    name: z.string().min(2).max(255).regex(VOLUME_NAME_PATTERN)
  }),
  'volumes:request-remove': z.strictObject({ names: idListSchema }),
  'volumes:request-prune': z.strictObject({ scope: z.enum(['anonymous', 'unused']) }),

  'stacks:create': z.strictObject({ blueprint: blueprintSchema }),
  // Bounded so a runaway input cannot become a giant outbound request (§8).
  'hub:search': z.strictObject({ query: z.string().min(1).max(120) }),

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
