/**
 * Image view models (§6 — map, don't leak).
 */

/** A repository reference split apart, so the UI never re-parses `repo:tag` strings. */
export interface ImageTag {
  readonly repository: string
  readonly tag: string
}

export interface ImageSummary {
  /** The engine's content digest, e.g. `sha256:8f2a…`. */
  readonly id: string
  /** The 12-character form the docker CLI shows. */
  readonly shortId: string
  /** Every `repo:tag` this image answers to. Empty for an untagged (dangling) image. */
  readonly tags: readonly ImageTag[]
  /** `repo@sha256:…` references, i.e. proof the image came from a registry. */
  readonly digests: readonly string[]
  readonly createdAtMs: number
  readonly sizeBytes: number
  /** Bytes shared with other images; the engine reports -1 when it has not computed it. */
  readonly sharedSizeBytes: number
  /** Number of containers referencing this image, counted from the engine's own list. */
  readonly containerCount: number
  /** True when nothing references it, i.e. a prune of unused images would take it. */
  readonly unused: boolean
  /**
   * Untagged, left behind by a rebuild. Dangling images are the safe prune target and the
   * ones the UI offers to clean up first.
   */
  readonly dangling: boolean
  /**
   * True when the image exists in a registry under some reference, so removing it is
   * recoverable with a pull. A locally built, untagged image is not — which is exactly the
   * distinction the DangerGuard warns about (§7).
   */
  readonly recoverable: boolean
}

/** What a prune should sweep. Both modes enumerate their targets before running (§7). */
export type ImagePruneScope = 'dangling' | 'unused'

/**
 * A request to add a tag to an existing image. `reference` is a full `repo:tag` (or bare
 * `repo`, which the engine reads as `:latest`); the target image is named by id, so tagging
 * never depends on which of its existing references the UI happened to show.
 */
export interface ImageTagRequest {
  readonly imageId: string
  readonly reference: string
}

/**
 * One layer in an image's build history (`docker history`). Newest first, as the engine
 * returns them. `createdBy` is the cleaned build instruction; `sizeBytes` of 0 marks a
 * metadata-only layer (ENV, CMD, LABEL) that adds no filesystem weight.
 */
export interface ImageHistoryLayer {
  readonly createdAtMs: number
  readonly createdBy: string
  readonly sizeBytes: number
  readonly comment: string
}
