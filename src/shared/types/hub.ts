/**
 * A Docker Hub search result, mapped to what the wizard shows (§6).
 *
 * Only the fields the UI needs: enough to judge whether an image is the one you meant,
 * and the reference needed to pull it.
 */
export interface HubImage {
  /** Full repository name as Hub reports it, e.g. `library/nginx` or `bitnami/redis`. */
  readonly name: string
  /** What to actually pull — official images drop their `library/` prefix. */
  readonly reference: string
  readonly description: string
  readonly stars: number
  readonly pulls: number
  readonly official: boolean
}
