import { useEffect, useRef } from 'react'
import type { EngineEvent } from '@shared/types/stream'

/**
 * Subscribes to the engine event stream for the lifetime of the calling component (§6).
 *
 * The subscription is always released on unmount — including when the promise resolves
 * after the component has already gone, which is the common case under StrictMode's
 * double-mount. An orphaned stream here would keep a worker-side engine connection alive.
 */
export function useEngineEvents(onEvent: (event: EngineEvent) => void): void {
  // Held in a ref so a changing callback identity never re-opens the stream.
  const handler = useRef(onEvent)
  handler.current = onEvent

  useEffect(() => {
    let dispose: (() => void) | undefined
    let cancelled = false

    void window.docknox.streams
      .subscribe({ kind: 'events' }, (frame) => {
        if (frame.type === 'event') handler.current(frame.event)
      })
      .then((result) => {
        if (!result.ok) return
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
  }, [])
}
