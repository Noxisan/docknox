import type { DockerError } from '@shared/types/docker-error'
import { err, ok, type Result } from '@shared/types/result'
import type { EngineHandle } from './connection'
import { toDockerError } from './errors'

/**
 * Image pulling, shared by the wizard and the images page (§4 — no duplication).
 *
 * Pulling is the one long-running read the app performs: it reaches the network, takes
 * minutes on a large image, and is worth watching. Both callers need the same progress
 * semantics, so the aggregation lives here rather than being reimplemented per feature.
 */

interface PullLayer {
  current: number
  total: number
}

/**
 * Aggregates the engine's per-layer pull output into one ratio.
 *
 * The engine reports each layer separately and repeats totals as they are revised, so
 * layers are tracked by id and summed rather than accumulated — otherwise a re-reported
 * layer would push progress past 100%.
 */
export function createPullTracker(): {
  push(frame: Record<string, unknown>): number | undefined
} {
  const layers = new Map<string, PullLayer>()

  return {
    push(frame) {
      const id = typeof frame['id'] === 'string' ? frame['id'] : undefined
      const detail = frame['progressDetail']
      if (id === undefined || typeof detail !== 'object' || detail === null) return undefined

      const { current, total } = detail as { current?: number; total?: number }
      if (typeof total !== 'number' || total <= 0) return undefined

      layers.set(id, { current: typeof current === 'number' ? current : 0, total })

      let done = 0
      let size = 0
      for (const layer of layers.values()) {
        done += layer.current
        size += layer.total
      }

      return size === 0 ? undefined : Math.min(1, done / size)
    }
  }
}

/** Progress is coalesced onto this interval; layer frames arrive far faster than any UI needs. */
const PROGRESS_INTERVAL_MS = 120

export type PullProgressSink = (ratio: number) => void

/**
 * Pulls an image, reporting an aggregate ratio while layers arrive.
 *
 * The engine reports a failed pull inside the stream rather than by rejecting the request,
 * so `followProgress` is the only place the real error surfaces — returning early on the
 * initial call would report success for a pull that never happened.
 */
export async function pullImage(
  handle: EngineHandle,
  reference: string,
  onProgress: PullProgressSink
): Promise<Result<void, DockerError>> {
  try {
    const stream = (await handle.client.pull(reference)) as NodeJS.ReadableStream
    const tracker = createPullTracker()
    let lastSent = 0

    await new Promise<void>((resolve, reject) => {
      handle.client.modem.followProgress(
        stream,
        (error: Error | null) => {
          if (error === null) resolve()
          else reject(error)
        },
        (frame: Record<string, unknown>) => {
          const ratio = tracker.push(frame)
          const now = Date.now()
          if (ratio === undefined || now - lastSent < PROGRESS_INTERVAL_MS) return
          lastSent = now
          onProgress(ratio)
        }
      )
    })

    return ok(undefined)
  } catch (cause) {
    return err(toDockerError(cause))
  }
}

/**
 * Splits a pull reference into the parts the engine wants.
 *
 * `docker pull nginx` means `nginx:latest`, and leaving the tag off entirely would pull
 * every tag in the repository — which is never what someone typing a name into a box
 * intends.
 */
export function normalizeReference(input: string): { reference: string; tag: string } {
  const trimmed = input.trim()
  const lastSlash = trimmed.lastIndexOf('/')
  const colon = trimmed.indexOf(':', lastSlash + 1)

  // A digest pin is already exact.
  if (trimmed.includes('@')) return { reference: trimmed, tag: '' }

  if (colon === -1) return { reference: `${trimmed}:latest`, tag: 'latest' }
  return { reference: trimmed, tag: trimmed.slice(colon + 1) }
}
