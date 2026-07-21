import { StringDecoder } from 'node:string_decoder'
import type { ContainerStats, EngineEvent, LogLine, StreamFrame } from '@shared/types/stream'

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

/* ---------------------------------------------------------------------- stats */

interface RawCpu {
  cpu_usage?: { total_usage?: number }
  system_cpu_usage?: number
  online_cpus?: number
}

interface RawStats {
  cpu_stats?: RawCpu
  precpu_stats?: RawCpu
  memory_stats?: {
    usage?: number
    limit?: number
    stats?: Record<string, number>
  }
  networks?: Record<string, { rx_bytes?: number; tx_bytes?: number }> | null
  blkio_stats?: { io_service_bytes_recursive?: { op?: string; value?: number }[] | null } | null
  pids_stats?: { current?: number }
}

function num(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/**
 * CPU as a percentage of the whole host, the way `docker stats` reports it.
 *
 * The engine gives cumulative counters, so a sample on its own means nothing — the figure
 * comes from the delta against the previous sample, scaled by core count. The very first
 * sample of a stream has no meaningful delta, and a restarted container can report a
 * counter that went backwards; both yield 0 rather than a nonsense spike.
 */
export function cpuPercent(raw: RawStats): number {
  const previousSystem = num(raw.precpu_stats?.system_cpu_usage)
  // No previous sample means no rate to compute. Treating an absent baseline as zero would
  // measure the delta against the machine's entire uptime and invent a plausible number.
  if (previousSystem <= 0) return 0

  const cpuDelta =
    num(raw.cpu_stats?.cpu_usage?.total_usage) - num(raw.precpu_stats?.cpu_usage?.total_usage)
  const systemDelta = num(raw.cpu_stats?.system_cpu_usage) - previousSystem
  if (cpuDelta <= 0 || systemDelta <= 0) return 0

  const cores = num(raw.cpu_stats?.online_cpus) || 1
  return (cpuDelta / systemDelta) * cores * 100
}

/**
 * The memory a container actually holds.
 *
 * Raw `usage` counts reclaimable page cache, which makes an idle container look like it is
 * consuming hundreds of megabytes. cgroup v2 reports that as `inactive_file`, v1 as
 * `cache`; subtracting it gives the working set the CLI shows.
 */
export function workingSetBytes(raw: RawStats): number {
  const usage = num(raw.memory_stats?.usage)
  const stats = raw.memory_stats?.stats ?? {}
  const reclaimable = num(stats['inactive_file']) || num(stats['cache'])
  return Math.max(0, usage - reclaimable)
}

export function mapStats(raw: RawStats, sampledAtMs: number): ContainerStats {
  const memoryBytes = workingSetBytes(raw)
  const memoryLimitBytes = num(raw.memory_stats?.limit)

  let networkRxBytes = 0
  let networkTxBytes = 0
  for (const iface of Object.values(raw.networks ?? {})) {
    networkRxBytes += num(iface.rx_bytes)
    networkTxBytes += num(iface.tx_bytes)
  }

  let blockReadBytes = 0
  let blockWriteBytes = 0
  for (const entry of raw.blkio_stats?.io_service_bytes_recursive ?? []) {
    const op = (entry.op ?? '').toLowerCase()
    if (op === 'read') blockReadBytes += num(entry.value)
    else if (op === 'write') blockWriteBytes += num(entry.value)
  }

  return {
    cpuPercent: cpuPercent(raw),
    memoryBytes,
    memoryLimitBytes,
    memoryPercent: memoryLimitBytes > 0 ? (memoryBytes / memoryLimitBytes) * 100 : 0,
    networkRxBytes,
    networkTxBytes,
    blockReadBytes,
    blockWriteBytes,
    pids: num(raw.pids_stats?.current),
    sampledAtMs
  }
}

/**
 * Decodes the engine's stats stream, which is newline-delimited JSON at roughly one sample
 * per second. Each sample already carries the previous one, so no state is kept here.
 */
export function createStatsDecoder(now: () => number = Date.now): FrameDecoder {
  const text = new StringDecoder('utf8')
  let partial = ''

  function consume(input: string): StreamFrame[] {
    partial += input
    const lines = partial.split('\n')
    partial = lines.pop() ?? ''

    const frames: StreamFrame[] = []
    for (const line of lines) {
      const trimmed = line.trim()
      if (trimmed.length === 0) continue
      try {
        frames.push({ type: 'stats', stats: mapStats(JSON.parse(trimmed) as RawStats, now()) })
      } catch {
        // A malformed sample is skipped; the next one is a second away.
      }
    }
    return frames
  }

  return {
    push: (chunk) => consume(text.write(chunk)),
    flush: () => {
      partial = ''
      text.end()
      return []
    }
  }
}

/* ----------------------------------------------------------------------- exec */

/**
 * Terminal output: raw bytes with no framing at all.
 *
 * An exec session runs with a TTY, so the engine sends exactly what the process wrote —
 * escape sequences included, which is what makes a shell prompt and an editor work. The
 * only decoding needed is UTF-8, held across chunk boundaries so a multi-byte character
 * split across two reads does not arrive as replacement glyphs.
 */
export function createExecDecoder(): FrameDecoder {
  const text = new StringDecoder('utf8')

  return {
    push: (chunk) => {
      const data = text.write(chunk)
      return data.length === 0 ? [] : [{ type: 'exec-output', data }]
    },
    flush: () => {
      const rest = text.end()
      return rest.length === 0 ? [] : [{ type: 'exec-output', data: rest }]
    }
  }
}
