import { StringDecoder } from 'node:string_decoder'
import type { EngineEvent, LogLine, StreamFrame } from '@shared/types/stream'

/**
 * Wire decoders for engine streams (§6).
 *
 * These are pure: bytes in, frames out, no sockets and no IO. The worker owns the stream
 * lifecycle, this module owns the parsing — which is the part that has edge cases worth
 * testing (chunk boundaries mid-frame, multi-byte UTF-8 split across reads, malformed
 * lines) and the part that must never be able to take a stream down.
 */

export interface FrameDecoder {
  /** Decodes a chunk into zero or more frames. Partial data is retained for the next one. */
  push(chunk: Buffer): StreamFrame[]
  /** Emits whatever is still buffered when the stream ends without a final newline. */
  flush(): StreamFrame[]
}

/**
 * A stream that never emits a newline must not grow without bound, so a partial line is
 * force-flushed past this length. 64 KiB is far above any realistic log line while still
 * bounding what one misbehaving container can pin in memory.
 */
const MAX_PARTIAL_LINE = 64 * 1024

/* --------------------------------------------------------------------- events */

/** `docker events` is newline-delimited JSON. */
export function createEventDecoder(): FrameDecoder {
  const text = new StringDecoder('utf8')
  let partial = ''
  let sequence = 0

  function toEngineEvent(raw: Record<string, unknown>): EngineEvent {
    const actor = (raw['Actor'] ?? {}) as { ID?: string; Attributes?: Record<string, string> }
    const timeNano = typeof raw['timeNano'] === 'number' ? raw['timeNano'] : undefined
    const time = typeof raw['time'] === 'number' ? raw['time'] : undefined

    sequence += 1

    return {
      // The engine can emit several events in the same nanosecond, so a local sequence
      // guarantees the id is actually unique for keying.
      id: `${String(timeNano ?? time ?? 0)}-${sequence}`,
      type: typeof raw['Type'] === 'string' ? raw['Type'] : 'unknown',
      action: typeof raw['Action'] === 'string' ? raw['Action'] : 'unknown',
      actorId: actor.ID ?? '',
      actorName: actor.Attributes?.['name'],
      timestampMs: timeNano !== undefined ? Math.floor(timeNano / 1e6) : (time ?? 0) * 1000
    }
  }

  function consume(input: string): StreamFrame[] {
    partial += input
    const lines = partial.split('\n')
    // The trailing fragment is not a complete object yet; it waits for the next chunk.
    partial = lines.pop() ?? ''

    const frames: StreamFrame[] = []
    for (const line of lines) {
      const trimmed = line.trim()
      if (trimmed.length === 0) continue
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>
        frames.push({ type: 'event', event: toEngineEvent(parsed) })
      } catch {
        // A malformed frame is skipped rather than killing an otherwise healthy stream.
      }
    }
    return frames
  }

  return {
    push: (chunk) => consume(text.write(chunk)),
    flush: () => {
      const rest = partial + text.end()
      partial = ''
      return rest.trim().length === 0 ? [] : consume(rest + '\n')
    }
  }
}

/* ----------------------------------------------------------------------- logs */

const STDOUT_HEADER = 1
const MULTIPLEX_HEADER_BYTES = 8

/** Splits the RFC3339 prefix the engine adds when logs are requested with timestamps. */
export function splitTimestamp(line: string): { timestampMs: number | undefined; text: string } {
  const boundary = line.indexOf(' ')
  if (boundary <= 0) return { timestampMs: undefined, text: line }

  const parsed = Date.parse(line.slice(0, boundary))
  if (Number.isNaN(parsed)) return { timestampMs: undefined, text: line }

  return { timestampMs: parsed, text: line.slice(boundary + 1) }
}

interface ChannelBuffer {
  readonly decoder: StringDecoder
  partial: string
}

/**
 * Decodes container output into lines.
 *
 * A container with a TTY writes raw bytes on a single channel; without one, the engine
 * multiplexes stdout and stderr into 8-byte-headed frames. Both shapes arrive here, and
 * a header can straddle a chunk boundary just as easily as a payload can, so the raw
 * bytes are buffered until a whole frame is present.
 */
export function createLogDecoder(options: { readonly tty: boolean }): FrameDecoder {
  let sequence = 0
  let pending: Buffer = Buffer.alloc(0)

  const channels: Record<LogLine['channel'], ChannelBuffer> = {
    stdout: { decoder: new StringDecoder('utf8'), partial: '' },
    stderr: { decoder: new StringDecoder('utf8'), partial: '' }
  }

  function toLine(channel: LogLine['channel'], raw: string): LogLine {
    sequence += 1
    // Windows-authored images and some runtimes emit CRLF; the CR is noise in the viewer.
    const cleaned = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    const { timestampMs, text } = splitTimestamp(cleaned)
    return { id: sequence, channel, timestampMs, text }
  }

  function emit(channel: LogLine['channel'], payload: Buffer, lines: LogLine[]): void {
    const buffer = channels[channel]
    buffer.partial += buffer.decoder.write(payload)

    const parts = buffer.partial.split('\n')
    buffer.partial = parts.pop() ?? ''

    for (const part of parts) lines.push(toLine(channel, part))

    // Nothing newline-terminated arrived and the buffer is oversized: emit it as a line of
    // its own rather than letting one endless write grow unbounded.
    if (buffer.partial.length > MAX_PARTIAL_LINE) {
      lines.push(toLine(channel, buffer.partial))
      buffer.partial = ''
    }
  }

  function drainMultiplexed(lines: LogLine[]): void {
    while (pending.length >= MULTIPLEX_HEADER_BYTES) {
      const size = pending.readUInt32BE(4)
      const total = MULTIPLEX_HEADER_BYTES + size
      if (pending.length < total) return

      const channel = pending[0] === STDOUT_HEADER ? 'stdout' : 'stderr'
      emit(channel, pending.subarray(MULTIPLEX_HEADER_BYTES, total), lines)
      pending = pending.subarray(total)
    }
  }

  return {
    push: (chunk) => {
      const lines: LogLine[] = []

      if (options.tty) {
        emit('stdout', chunk, lines)
      } else {
        pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk])
        drainMultiplexed(lines)
      }

      return lines.length === 0 ? [] : [{ type: 'log', lines }]
    },
    flush: () => {
      const lines: LogLine[] = []

      for (const channel of ['stdout', 'stderr'] as const) {
        const buffer = channels[channel]
        const rest = buffer.partial + buffer.decoder.end()
        buffer.partial = ''
        if (rest.length > 0) lines.push(toLine(channel, rest))
      }

      // A truncated final frame is dropped: half a header carries no decodable payload.
      pending = Buffer.alloc(0)

      return lines.length === 0 ? [] : [{ type: 'log', lines }]
    }
  }
}
