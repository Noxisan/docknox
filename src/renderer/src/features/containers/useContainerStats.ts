import { useEffect, useState } from 'react'
import type { ContainerStats } from '@shared/types/stream'
import type { DockerError } from '@shared/types/docker-error'

export interface StatsStream {
  readonly stats: ContainerStats | undefined
  /** Recent samples, oldest first, for the sparkline. */
  readonly history: readonly ContainerStats[]
  readonly error: DockerError | undefined
  readonly waiting: boolean
}

/** Roughly a minute at the engine's one-sample-a-second cadence. */
const HISTORY_LIMIT = 60

/**
 * Follows one container's resource use for as long as the caller shows it (§6).
 *
 * The subscription is released on unmount and whenever the container changes, including
 * when the subscribe promise resolves after the view has gone — an orphaned stats stream
 * would keep the engine sampling a container nobody is watching.
 */
export function useContainerStats(containerId: string | undefined): StatsStream {
  const [stats, setStats] = useState<ContainerStats | undefined>(undefined)
  const [history, setHistory] = useState<readonly ContainerStats[]>([])
  const [error, setError] = useState<DockerError | undefined>(undefined)
  const [waiting, setWaiting] = useState(true)

  useEffect(() => {
    if (containerId === undefined) return undefined

    setStats(undefined)
    setHistory([])
    setError(undefined)
    setWaiting(true)

    let dispose: (() => void) | undefined
    let cancelled = false

    void window.docknox.streams
      .subscribe({ kind: 'stats', containerId }, (frame) => {
        if (frame.type === 'stats') {
          setWaiting(false)
          setStats(frame.stats)
          setHistory((current) => [...current, frame.stats].slice(-HISTORY_LIMIT))
        } else if (frame.type === 'error') {
          setError(frame.error)
          setWaiting(false)
        } else if (frame.type === 'closed') {
          // A container that stops ends its stats stream; the last sample stays on screen.
          setWaiting(false)
        }
      })
      .then((result) => {
        if (!result.ok) {
          if (!cancelled) {
            setError(result.error)
            setWaiting(false)
          }
          return
        }
        if (cancelled) {
          result.value.dispose()
          return
        }
        dispose = result.value.dispose
      })

    return () => {
      cancelled = true
      dispose?.()
    }
  }, [containerId])

  return { stats, history, error, waiting }
}
