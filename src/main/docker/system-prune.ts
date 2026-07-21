import type { ContainerSummary } from '@shared/types/container'
import type { DangerPlan, DangerTarget } from '@shared/types/danger'
import type { ImageSummary } from '@shared/types/image'
import type { NetworkSummary } from '@shared/types/network'
import { ok } from '@shared/types/result'
import type { EngineHandle } from './connection'
import { isPrunableContainer } from './containers'
import { toDockerError } from './errors'
import type { DangerGuard } from './guard/danger-guard'
import { isDanglingImage } from './images'
import { isPrunableNetwork } from './networks'

/**
 * The global sweep (§1, §7).
 *
 * Composed from the same eligibility rules the per-resource prunes use, never a second
 * implementation of them: a container that is too risky to sweep from the Containers page
 * must be equally untouchable from here, and that only stays true if there is one
 * definition of each rule.
 *
 * Three deliberate limits:
 *
 *  - **Volumes are never included.** `docker system prune` excludes them too, and for good
 *    reason: they are the one resource whose removal cannot be undone. Reclaiming volume
 *    space stays a separate, deliberate act on the Volumes page.
 *  - **Only dangling images.** An image someone pulled on purpose is not rubbish merely
 *    because nothing runs it this minute.
 *  - **No cascading.** Removing stopped containers frees more images and networks, but this
 *    plan removes exactly what it listed and nothing else. A sweep that quietly grows
 *    between the confirmation and the execution is precisely what §7 forbids; running it
 *    twice is the honest way to reach a fixed point.
 */

export interface SystemPruneInput {
  readonly containers: readonly ContainerSummary[]
  readonly images: readonly ImageSummary[]
  readonly networks: readonly NetworkSummary[]
}

/** What the sweep would take, by resource, so the UI can say so before anything is planned. */
export function collectPrunable(input: SystemPruneInput): {
  containers: ContainerSummary[]
  images: ImageSummary[]
  networks: NetworkSummary[]
  bytes: number
} {
  const containers = input.containers.filter(isPrunableContainer)
  const images = input.images.filter(isDanglingImage)
  const networks = input.networks.filter(isPrunableNetwork)

  return {
    containers,
    images,
    networks,
    // Only image sizes are known here. Containers report their writable layer only under
    // `df`, and networks occupy nothing, so this is an understatement by construction —
    // which is the safe direction for a figure attached to a delete button.
    bytes: images.reduce((total, image) => total + image.sizeBytes, 0)
  }
}

function target(id: string, label: string, detail: string): DangerTarget {
  return { id, label, detail, destroysData: false }
}

export function proposeSystemPrune(
  guard: DangerGuard,
  handle: EngineHandle,
  input: SystemPruneInput
): DangerPlan {
  const { containers, images, networks, bytes } = collectPrunable(input)

  const targets: DangerTarget[] = [
    ...containers.map((container) => target(container.id, container.name, container.image)),
    ...images.map((image) => target(image.id, image.shortId, 'image')),
    ...networks.map((network) => target(`network:${network.id}`, network.name, 'network'))
  ]

  return guard.propose(
    {
      kind: 'system.prune',
      targets,
      summaryKey: 'danger.system.prune',
      summaryParams: {
        count: targets.length,
        containers: containers.length,
        images: images.length,
        networks: networks.length,
        bytes
      }
    },
    async () => {
      const succeeded: string[] = []
      const failed: { id: string; messageKey: string }[] = []

      // Containers first: a network cannot be removed while endpoints are attached, and an
      // image cannot be removed while a container references it.
      for (const container of containers) {
        try {
          await handle.client.getContainer(container.id).remove({ force: false, v: false })
          succeeded.push(container.id)
        } catch (cause) {
          failed.push({ id: container.id, messageKey: toDockerError(cause).messageKey })
        }
      }

      for (const network of networks) {
        try {
          await handle.client.getNetwork(network.id).remove()
          succeeded.push(`network:${network.id}`)
        } catch (cause) {
          failed.push({ id: `network:${network.id}`, messageKey: toDockerError(cause).messageKey })
        }
      }

      for (const image of images) {
        try {
          await handle.client.getImage(image.id).remove({ force: false, noprune: false })
          succeeded.push(image.id)
        } catch (cause) {
          failed.push({ id: image.id, messageKey: toDockerError(cause).messageKey })
        }
      }

      return ok({ kind: 'system.prune' as const, succeeded, failed })
    }
  )
}
