/**
 * Compose's naming convention, in one place (§4 — never duplicate across processes).
 *
 * The wizard has to show the names before anything exists, and the main process has to
 * create exactly those names. Both import this, so what the review step promises and what
 * the engine receives cannot drift apart.
 */

export function containerName(project: string, serviceId: string): string {
  return `${project}-${serviceId}-1`
}

export function networkName(project: string): string {
  return `${project}_default`
}

export function volumeName(project: string, serviceId: string, volume: string): string {
  return `${project}_${serviceId}_${volume}`
}

/** Turns a typed-in title into a project name the engine will accept. */
export function slugifyProject(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
    .slice(0, 63)
}
