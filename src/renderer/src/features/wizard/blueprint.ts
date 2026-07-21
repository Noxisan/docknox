import type { CatalogueService } from '@shared/catalogue/services'
import { CATALOGUE_BY_ID } from '@shared/catalogue/services'
import { containerName } from '@shared/stack-naming'
import type { EnvEntry, StackService } from '@shared/types/stack'

/**
 * Composing a blueprint from catalogue blocks (§10 — no business logic in components).
 *
 * Everything here is pure so the wizard's promises are testable: what a block becomes when
 * dropped, how a service finds its database, and what stops a build from being allowed.
 */

/* ---------------------------------------------------------------- placeholders */

const PLACEHOLDER = /\{\{([a-z0-9_-]+)\}\}/gi

/**
 * Replaces `{{mysql}}` with the container name that service will have.
 *
 * A reference to a service that is not in the stack is left as-is rather than blanked: the
 * user can see the unresolved token and fix it, where an empty value would look configured
 * and fail at runtime.
 */
export function resolvePlaceholders(
  value: string,
  project: string,
  present: ReadonlySet<string>
): string {
  return value.replace(PLACEHOLDER, (match, id: string) =>
    present.has(id) ? containerName(project, id) : match
  )
}

/**
 * Service ids a value references but the stack does not contain.
 *
 * A placeholder is only a problem when its target is missing: `{{mysql}}` alongside a
 * MySQL block is exactly how the catalogue wires services together, and flagging it would
 * make every correctly linked stack unbuildable.
 */
export function unresolvedReferences(value: string, present: ReadonlySet<string>): string[] {
  const missing: string[] = []

  for (const match of value.matchAll(PLACEHOLDER)) {
    const id = match[1]
    if (id !== undefined && !present.has(id)) missing.push(id)
  }

  return missing
}

/* -------------------------------------------------------------------- secrets */

const SECRET_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

/**
 * Generates a password for a service that demands one.
 *
 * Shipping a default like "changeme" would mean every stack docknox builds has the same
 * credentials, so required secrets are generated per stack instead — from the platform
 * CSPRNG, never Math.random (§8). Ambiguous glyphs are left out because these get retyped.
 */
export function generateSecret(length = 24): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)

  let secret = ''
  for (const byte of bytes) {
    secret += SECRET_ALPHABET[byte % SECRET_ALPHABET.length]
  }
  return secret
}

/* ------------------------------------------------------------ catalogue → stack */

/** Turns a catalogue block into a service, filling required secrets with generated values. */
export function fromCatalogue(service: CatalogueService): StackService {
  return {
    id: service.id,
    image: service.image,
    tag: service.tag,
    ports: service.ports.map((port) => ({
      containerPort: port.containerPort,
      protocol: port.protocol ?? 'tcp',
      ...(port.hostPort !== undefined ? { hostPort: port.hostPort } : {})
    })),
    env: service.env.map((entry) => ({
      key: entry.key,
      value: entry.generate === true && entry.value.length === 0 ? generateSecret() : entry.value,
      ...(entry.secret === true ? { secret: true } : {})
    })),
    volumes: service.volumes.map((volume) => ({
      name: volume.name,
      containerPath: volume.containerPath
    })),
    dependsOn: [...(service.requires ?? [])],
    restart: service.restart ?? 'unless-stopped',
    source: 'catalogue'
  }
}

/** Turns a Docker Hub result into a service. Nothing is assumed about how it runs. */
export function fromHub(reference: string, existingIds: ReadonlySet<string>): StackService {
  const [repository = reference, tag = 'latest'] = splitReference(reference)
  const base = (repository.split('/').pop() ?? repository)
    .replace(/[^a-z0-9_-]/gi, '-')
    .toLowerCase()

  return {
    id: uniqueId(base.length > 0 ? base : 'service', existingIds),
    image: repository,
    tag,
    // No ports, env or volumes: docknox does not know what an arbitrary image needs, and
    // inventing bindings would be a guess presented as a default.
    ports: [],
    env: [],
    volumes: [],
    dependsOn: [],
    restart: 'unless-stopped',
    source: 'hub'
  }
}

function splitReference(reference: string): [string, string?] {
  const lastSlash = reference.lastIndexOf('/')
  const colon = reference.indexOf(':', lastSlash + 1)
  if (colon === -1) return [reference]
  return [reference.slice(0, colon), reference.slice(colon + 1)]
}

/** Keeps ids unique, since the id becomes the container name. */
export function uniqueId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base
  for (let suffix = 2; suffix < 100; suffix += 1) {
    const candidate = `${base}-${suffix}`
    if (!taken.has(candidate)) return candidate
  }
  return `${base}-${Date.now()}`
}

/** Catalogue blocks this stack needs but does not have yet. */
export function missingRequirements(services: readonly StackService[]): string[] {
  const present = new Set(services.map((service) => service.id))
  const missing = new Set<string>()

  for (const service of services) {
    for (const dependency of service.dependsOn) {
      if (!present.has(dependency) && CATALOGUE_BY_ID.has(dependency)) missing.add(dependency)
    }
  }

  return [...missing]
}

/* ----------------------------------------------------------------- validation */

export type BlueprintProblem =
  | { readonly kind: 'no-services' }
  | { readonly kind: 'invalid-name' }
  | { readonly kind: 'missing-env'; readonly serviceId: string; readonly key: string }
  | { readonly kind: 'unresolved-reference'; readonly serviceId: string; readonly key: string }
  | { readonly kind: 'duplicate-host-port'; readonly hostPort: number }
  | { readonly kind: 'missing-dependency'; readonly serviceId: string; readonly dependency: string }

const PROJECT_NAME = /^[a-z0-9][a-z0-9_-]*$/

/**
 * Everything that would make this stack fail or surprise, found before anything is created.
 *
 * The wizard blocks the build on these rather than letting the engine reject it halfway,
 * because a half-created stack is the user's problem to clean up (§7).
 */
export function findProblems(
  project: string,
  services: readonly StackService[],
  required: ReadonlyMap<string, ReadonlySet<string>>
): BlueprintProblem[] {
  const problems: BlueprintProblem[] = []

  if (services.length === 0) problems.push({ kind: 'no-services' })
  if (!PROJECT_NAME.test(project)) problems.push({ kind: 'invalid-name' })

  const present = new Set(services.map((service) => service.id))
  const hostPorts = new Map<number, number>()

  for (const service of services) {
    for (const entry of service.env) {
      if (required.get(service.id)?.has(entry.key) === true && entry.value.trim().length === 0) {
        problems.push({ kind: 'missing-env', serviceId: service.id, key: entry.key })
      }
      if (unresolvedReferences(entry.value, present).length > 0) {
        problems.push({ kind: 'unresolved-reference', serviceId: service.id, key: entry.key })
      }
    }

    for (const port of service.ports) {
      if (port.hostPort === undefined) continue
      hostPorts.set(port.hostPort, (hostPorts.get(port.hostPort) ?? 0) + 1)
    }

    for (const dependency of service.dependsOn) {
      if (!present.has(dependency)) {
        problems.push({ kind: 'missing-dependency', serviceId: service.id, dependency })
      }
    }
  }

  for (const [hostPort, count] of hostPorts) {
    // Two services on one host port is a guaranteed failure at start, and the second one
    // fails after the first is already running.
    if (count > 1) problems.push({ kind: 'duplicate-host-port', hostPort })
  }

  return problems
}

/** The env keys each catalogue block refuses to start without. */
export function requiredEnvKeys(): Map<string, ReadonlySet<string>> {
  const required = new Map<string, ReadonlySet<string>>()

  for (const service of CATALOGUE_BY_ID.values()) {
    const keys = service.env.filter((entry) => entry.required === true).map((entry) => entry.key)
    if (keys.length > 0) required.set(service.id, new Set(keys))
  }

  return required
}

/** Applies placeholder resolution across the stack, ready to send to the main process. */
export function resolveStack(project: string, services: readonly StackService[]): StackService[] {
  const present = new Set(services.map((service) => service.id))

  return services.map((service) => ({
    ...service,
    env: service.env.map((entry): EnvEntry => ({
      ...entry,
      value: resolvePlaceholders(entry.value, project, present)
    }))
  }))
}
