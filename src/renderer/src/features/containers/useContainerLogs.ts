import { useCallback, useEffect, useRef, useState } from 'react'
import type { DockerError } from '@shared/types/docker-error'
import type { LogLine } from '@shared/types/stream'

/** History replayed by the engine when the stream opens. */
export const LOG_TAIL = 500

/**
 * The viewer keeps a window, not a transcript. A container logging continuously would
 * otherwise grow the renderer's heap without limit for output nobody scrolls back to.
 */
export const LOG_BUFFER_LIMIT = 5000

/** Frames are coalesced onto this window so a noisy container costs renders, not one per chunk. */
const FLUSH_INTERVAL_MS = 100

export type LogStreamStatus = 'connecting' | 'streaming' | 'ended' | 'failed'

export interface LogStream {
  readonly lines: readonly LogLine[]
  readonly status: LogStreamStatus
  readonly error: DockerError | undefined
  /** Whether output was dropped off the top of the buffer. */
  readonly truncated: boolean
  clear(): void
}

/**
 * Follows one container's log stream for as long as the caller shows it (§6).
 *
 * The subscription is released on unmount and whenever the container changes, including
 * when the subscribe promise resolves after the view has already gone — otherwise the
 * worker would keep reading from a stream nobody is watching.
 */
export function useContainerLogs(containerId: string | undefined): LogStream {
  const [lines, setLines] = useState<readonly LogLine[]>([])
  const [status, setStatus] = useState<LogStreamStatus>('connecting')
  const [error, setError] = useState<DockerError | undefined>(undefined)
  const [truncated, setTruncated] = useState(false)

  // Incoming lines land here first and are drained on a timer; writing state per frame
  // would re-render the viewer as fast as the container writes.
  const buffered = useRef<LogLine[]>([])

  const clear = useCallback(() => {
    buffered.current = []
    setLines([])
    setTruncated(false)
  }, [])

  useEffect(() => {
    if (containerId === undefined) return undefined

    buffered.current = []
    setLines([])
    setTruncated(false)
    setError(undefined)
    setStatus('connecting')

    let dispose: (() => void) | undefined
    let cancelled = false

    const flush = setInterval(() => {
      const pending = buffered.current
      if (pending.length === 0) return
      buffered.current = []

      setLines((current) => {
        const next = current.concat(pending)
        if (next.length <= LOG_BUFFER_LIMIT) return next
        setTruncated(true)
        return next.slice(next.length - LOG_BUFFER_LIMIT)
      })
    }, FLUSH_INTERVAL_MS)

    void window.docknox.streams
      .subscribe({ kind: 'logs', containerId, tail: LOG_TAIL }, (frame) => {
        switch (frame.type) {
          case 'open':
            setStatus('streaming')
            break
          case 'log':
            buffered.current.push(...frame.lines)
            break
          case 'error':
            setError(frame.error)
            setStatus('failed')
            break
          case 'closed':
            // The container exited or the engine ended the stream; the lines already
            // shown stay on screen because they are still what it printed.
            setStatus('ended')
            break
        }
      })
      .then((result) => {
        if (!result.ok) {
          if (!cancelled) {
            setError(result.error)
            setStatus('failed')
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
      clearInterval(flush)
      dispose?.()
    }
  }, [containerId])

  return { lines, status, error, truncated, clear }
}
