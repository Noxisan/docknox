import type {
  ImageHistoryLayer,
  ImagePruneScope,
  ImageSummary,
  ImageTag,
  ImageTagRequest
} from '@shared/types/image'
import type { DangerPlan, DangerTarget } from '@shared/types/danger'
import type { DockerError } from '@shared/types/docker-error'
import { err, ok, type Result } from '@shared/types/result'
import type { EngineHandle } from './connection'
import type { RawContainer } from './containers'
import { operationError, toDockerError } from './errors'
import { normalizeReference, pullImage, type PullProgressSink } from './pull'
import type { DangerGuard } from './guard/danger-guard'

/**
 * Image domain service (§6).
 *
 * Images have no lifecycle to speak of — they exist or they don't — so everything this
 * service exposes beyond listing is destructive, and none of it is reachable without
 * going through the DangerGuard first (§7).
 */

/* ------------------------------------------------------------------ raw shapes */

export interface RawImage {
  Id?: string
  ParentId?: string
  RepoTags?: string[] | null
  RepoDigests?: string[] | null
  /** Seconds since the epoch. */
  Created?: number
  Size?: number
  SharedSize?: number
  Labels?: Record<string, string> | null
}

/* ---------------------------------------------------------------------- mappers */

/** The placeholder the engine uses for both halves of an untagged image's reference. */
const NONE = '<none>'

/**
 * Splits a `registry/repo:tag` reference.
 *
 * A colon before the last slash belongs to a registry port (`localhost:5000/app`), not to
 * a tag, so only a colon in the final segment separates one.
 */
export function parseImageRef(reference: string): ImageTag | undefined {
  if (reference.length === 0 || reference.startsWith(NONE)) return undefined

  const lastSlash = reference.lastIndexOf('/')
  const colon = reference.indexOf(':', lastSlash + 1)
  if (colon === -1) return { repository: reference, tag: 'latest' }

  const repository = reference.slice(0, colon)
  const tag = reference.slice(colon + 1)
  if (repository.length === 0 || tag.length === 0 || tag === NONE) return undefined

  return { repository, tag }
}

function num(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** Counts, per image id, how many containers reference it. */
export function countImageUsage(containers: readonly RawContainer[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const container of containers) {
    const imageId = container.ImageID
    if (imageId === undefined || imageId.length === 0) continue
    counts.set(imageId, (counts.get(imageId) ?? 0) + 1)
  }
  return counts
}

export function mapImage(
  raw: RawImage,
  usage: ReadonlyMap<string, number> = new Map()
): ImageSummary {
  const id = raw.Id ?? ''
  const tags = (raw.RepoTags ?? [])
    .map(parseImageRef)
    .filter((tag): tag is ImageTag => tag !== undefined)
  const digests = (raw.RepoDigests ?? []).filter((digest) => !digest.startsWith(NONE))
  const containerCount = usage.get(id) ?? 0
  const dangling = tags.length === 0

  return {
    id,
    // The digest carries a `sha256:` prefix the CLI never shows.
    shortId: (id.includes(':') ? (id.split(':')[1] ?? id) : id).slice(0, 12),
    tags,
    digests,
    createdAtMs: num(raw.Created) * 1000,
    sizeBytes: num(raw.Size),
    sharedSizeBytes: typeof raw.SharedSize === 'number' ? raw.SharedSize : -1,
    containerCount,
    unused: containerCount === 0,
    dangling,
    // A digest reference means some registry still holds these bytes. Without one — a
    // local build, or an image whose tag was overwritten — removal is final.
    recoverable: digests.length > 0
  }
}

/** The reference a person would recognise: a tag if there is one, otherwise the short id. */
export function displayName(image: ImageSummary): string {
  const first = image.tags[0]
  return first === undefined ? image.shortId : `${first.repository}:${first.tag}`
}

/**
 * What a system prune takes: untagged leftovers nothing references. Deliberately not every
 * unused image — `docker system prune` does not take those either, and an image someone
 * pulled deliberately is not rubbish just because nothing runs it right now.
 */
export function isDanglingImage(image: ImageSummary): boolean {
  return image.dangling && image.unused
}

/* --------------------------------------------------------------------- service */

export interface ImageRemoveRequest {
  readonly ids: readonly string[]
  /** Removes an image even while a container references it. */
  readonly force: boolean
}

function describeTarget(image: ImageSummary): DangerTarget {
  return {
    id: image.id,
    label: displayName(image),
    detail: image.shortId,
    // Data is only truly lost when the bytes exist nowhere else.
    destroysData: !image.recoverable
  }
}

/** One raw entry from the engine's image-history response. */
export interface RawHistoryLayer {
  Created?: number
  CreatedBy?: string
  Size?: number
  Comment?: string
}

/**
 * Makes a build-history command readable. The engine records the literal builder step, which
 * for a Dockerfile is wrapped in shell noise: `/bin/sh -c #(nop)  CMD ["nginx"]` is really just
 * `CMD ["nginx"]`, and `/bin/sh -c apt-get update` is a `RUN`. Strip the wrapper so the layer
 * reads like the line that produced it.
 */
export function cleanHistoryCommand(createdBy: string): string {
  const nop = createdBy.match(/^\/bin\/sh -c #\(nop\)\s+(.*)$/)
  if (nop?.[1] !== undefined) return nop[1].trim()

  const run = createdBy.match(/^\/bin\/sh -c\s+(.*)$/)
  if (run?.[1] !== undefined) return `RUN ${run[1].trim()}`

  return createdBy.trim()
}

export function mapHistoryLayer(raw: RawHistoryLayer): ImageHistoryLayer {
  return {
    createdAtMs: typeof raw.Created === 'number' && raw.Created > 0 ? raw.Created * 1000 : 0,
    createdBy: cleanHistoryCommand(raw.CreatedBy ?? ''),
    sizeBytes: typeof raw.Size === 'number' && raw.Size >= 0 ? raw.Size : 0,
    comment: raw.Comment ?? ''
  }
}

export function createImageService(guard: DangerGuard) {
  /**
   * Lists images with their usage counted from the engine's own container list.
   *
   * `listImages` reports `Containers: -1` unless the daemon has computed disk usage, so
   * the count is derived here instead — an image the UI calls "unused" must actually be
   * unused, since that is what a prune will act on.
   */
  async function list(handle: EngineHandle): Promise<Result<ImageSummary[], DockerError>> {
    try {
      const [rawImages, rawContainers] = await Promise.all([
        handle.client.listImages({ all: false }) as Promise<RawImage[]>,
        handle.client.listContainers({ all: true }) as Promise<RawContainer[]>
      ])

      const usage = countImageUsage(rawContainers)
      return ok(rawImages.map((raw) => mapImage(raw, usage)))
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  async function removeOne(
    handle: EngineHandle,
    image: ImageSummary,
    force: boolean
  ): Promise<Result<void, DockerError>> {
    try {
      await handle.client.getImage(image.id).remove({ force, noprune: false })
      return ok(undefined)
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  /** Runs a batch and reports honestly: one refusal must not hide the rest (§6). */
  async function removeEach(
    handle: EngineHandle,
    images: readonly ImageSummary[],
    force: boolean,
    kind: 'image.remove' | 'image.prune'
  ): Promise<
    Result<
      { kind: typeof kind; succeeded: string[]; failed: { id: string; messageKey: string }[] },
      DockerError
    >
  > {
    const succeeded: string[] = []
    const failed: { id: string; messageKey: string }[] = []

    for (const image of images) {
      const result = await removeOne(handle, image, force)
      if (result.ok) succeeded.push(image.id)
      else failed.push({ id: image.id, messageKey: result.error.messageKey })
    }

    return ok({ kind, succeeded, failed })
  }

  function proposeRemove(
    handle: EngineHandle,
    request: ImageRemoveRequest,
    known: readonly ImageSummary[]
  ): DangerPlan {
    const selected = known.filter((image) => request.ids.includes(image.id))
    const inUse = selected.filter((image) => image.containerCount > 0)
    const unrecoverable = selected.filter((image) => !image.recoverable)

    return guard.propose(
      {
        kind: 'image.remove',
        targets: selected.map(describeTarget),
        // The consequence sentence changes with the facts: an image no registry can hand
        // back is a different decision from one a pull would restore (§7).
        summaryKey:
          unrecoverable.length > 0 ? 'danger.image.removeUnrecoverable' : 'danger.image.remove',
        summaryParams: {
          count: selected.length,
          inUse: inUse.length,
          unrecoverable: unrecoverable.length
        }
      },
      () => removeEach(handle, selected, request.force, 'image.remove')
    )
  }

  /**
   * Builds a prune plan from the images that are actually eligible right now.
   *
   * The engine's own prune would decide its targets at execution time, which is precisely
   * what §7 forbids: the user must see the list they are agreeing to. So docknox
   * enumerates the eligible images and removes exactly those, one by one.
   */
  function proposePrune(
    handle: EngineHandle,
    scope: ImagePruneScope,
    known: readonly ImageSummary[]
  ): DangerPlan {
    const eligible = known.filter((image) =>
      scope === 'dangling' ? isDanglingImage(image) : image.unused
    )
    const unrecoverable = eligible.filter((image) => !image.recoverable)

    return guard.propose(
      {
        kind: 'image.prune',
        targets: eligible.map(describeTarget),
        summaryKey:
          scope === 'dangling' ? 'danger.image.pruneDangling' : 'danger.image.pruneUnused',
        summaryParams: {
          count: eligible.length,
          unrecoverable: unrecoverable.length,
          bytes: eligible.reduce((total, image) => total + image.sizeBytes, 0)
        }
      },
      // Never forced: an image that gained a container between the plan and the
      // confirmation must fail loudly rather than be torn out from under it.
      () => removeEach(handle, eligible, false, 'image.prune')
    )
  }

  /**
   * Pulls an image by reference.
   *
   * Not guarded: pulling creates, it never destroys. It is also the one action that
   * reaches a registry, so it happens only when someone explicitly asks for a reference —
   * never as a side effect of viewing a page (§7).
   */
  async function pull(
    handle: EngineHandle,
    input: string,
    onProgress: PullProgressSink
  ): Promise<Result<void, DockerError>> {
    const { reference } = normalizeReference(input)
    return pullImage(handle, reference, onProgress)
  }

  /**
   * Adds a tag to an existing image. The target is named by id, so the new reference is a
   * second name for the same image — nothing is copied or removed (§7), so no guard. A
   * reference that passes the transport's grammar but is not a usable `repo:tag` (e.g. a
   * trailing colon) is rejected here rather than handed to the engine half-formed.
   */
  async function tag(
    handle: EngineHandle,
    request: ImageTagRequest
  ): Promise<Result<void, DockerError>> {
    const parsed = parseImageRef(request.reference)
    if (parsed === undefined) return err(operationError('invalid-request'))

    try {
      await handle.client
        .getImage(request.imageId)
        .tag({ repo: parsed.repository, tag: parsed.tag })
      return ok(undefined)
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  /** The image's build history, newest layer first. Read-only, so no guard. */
  async function history(
    handle: EngineHandle,
    imageId: string
  ): Promise<Result<ImageHistoryLayer[], DockerError>> {
    try {
      const raw = (await handle.client.getImage(imageId).history()) as RawHistoryLayer[]
      return ok(raw.map(mapHistoryLayer))
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  return { list, pull, tag, history, proposeRemove, proposePrune }
}

export type ImageService = ReturnType<typeof createImageService>
