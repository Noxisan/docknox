import { describe, expect, it } from 'vitest'
import {
  cpuPercent,
  createStatsDecoder,
  mapStats,
  workingSetBytes
} from '../../src/main/streams/decoders'
import type { StreamFrame } from '../../src/shared/types/stream'

/**
 * Stats decoding (§11).
 *
 * The engine hands over cumulative counters, not the numbers anyone wants to read. The
 * arithmetic that turns them into a CPU percentage and a working set is the whole feature,
 * and it is exactly where a plausible-looking wrong answer would go unnoticed.
 */

const sample = {
  cpu_stats: {
    cpu_usage: { total_usage: 2_000_000_000 },
    system_cpu_usage: 100_000_000_000,
    online_cpus: 4
  },
  precpu_stats: {
    cpu_usage: { total_usage: 1_000_000_000 },
    system_cpu_usage: 90_000_000_000
  },
  memory_stats: {
    usage: 600_000_000,
    limit: 2_000_000_000,
    stats: { inactive_file: 100_000_000 }
  },
  networks: {
    eth0: { rx_bytes: 1_000, tx_bytes: 2_000 },
    eth1: { rx_bytes: 500, tx_bytes: 250 }
  },
  blkio_stats: {
    io_service_bytes_recursive: [
      { op: 'read', value: 4_096 },
      { op: 'write', value: 8_192 },
      { op: 'sync', value: 999 }
    ]
  },
  pids_stats: { current: 12 }
}

describe('cpuPercent', () => {
  it('scales the delta by the number of cores, the way docker stats does', () => {
    // 1e9 of 1e10 system delta = 10% of one core, across 4 cores = 40% of the host.
    expect(cpuPercent(sample)).toBeCloseTo(40)
  })

  it('reports zero for the first sample of a stream', () => {
    // precpu is empty until a second sample exists; a delta against nothing is not 100%.
    expect(cpuPercent({ cpu_stats: sample.cpu_stats })).toBe(0)
  })

  it('reports zero when a counter goes backwards', () => {
    // A restarted container resets its counters; the result must not be negative or huge.
    expect(
      cpuPercent({ ...sample, cpu_stats: { ...sample.cpu_stats, cpu_usage: { total_usage: 0 } } })
    ).toBe(0)
  })

  it('assumes a single core when the engine omits the count', () => {
    const { online_cpus: _omitted, ...cpu } = sample.cpu_stats

    expect(cpuPercent({ ...sample, cpu_stats: cpu })).toBeCloseTo(10)
  })

  it('survives an empty payload', () => {
    expect(cpuPercent({})).toBe(0)
  })
})

describe('workingSetBytes', () => {
  it('subtracts reclaimable page cache on cgroup v2', () => {
    expect(workingSetBytes(sample)).toBe(500_000_000)
  })

  it('falls back to the cgroup v1 cache field', () => {
    const v1 = { memory_stats: { usage: 300, limit: 1000, stats: { cache: 100 } } }

    expect(workingSetBytes(v1)).toBe(200)
  })

  it('never reports a negative working set', () => {
    const odd = { memory_stats: { usage: 100, stats: { inactive_file: 500 } } }

    expect(workingSetBytes(odd)).toBe(0)
  })
})

describe('mapStats', () => {
  const stats = mapStats(sample, 1_750_000_000_000)

  it('sums every network interface', () => {
    expect(stats.networkRxBytes).toBe(1_500)
    expect(stats.networkTxBytes).toBe(2_250)
  })

  it('counts only read and write block operations', () => {
    // `sync` and friends are not IO volume and would double-count if summed.
    expect(stats.blockReadBytes).toBe(4_096)
    expect(stats.blockWriteBytes).toBe(8_192)
  })

  it('expresses memory against the limit', () => {
    expect(stats.memoryPercent).toBeCloseTo(25)
  })

  it('reports zero percent rather than dividing by a missing limit', () => {
    const unlimited = mapStats({ memory_stats: { usage: 100 } }, 0)

    expect(unlimited.memoryPercent).toBe(0)
  })

  it('carries the process count and sample time', () => {
    expect(stats.pids).toBe(12)
    expect(stats.sampledAtMs).toBe(1_750_000_000_000)
  })
})

describe('createStatsDecoder', () => {
  const line = (payload: object): Buffer => Buffer.from(`${JSON.stringify(payload)}\n`, 'utf8')

  function statsOf(frames: readonly StreamFrame[]): number[] {
    return frames.flatMap((frame) => (frame.type === 'stats' ? [frame.stats.cpuPercent] : []))
  }

  it('emits one frame per sample', () => {
    const decoder = createStatsDecoder(() => 0)

    expect(statsOf(decoder.push(Buffer.concat([line(sample), line(sample)])))).toHaveLength(2)
  })

  it('buffers a sample split across chunks', () => {
    const decoder = createStatsDecoder(() => 0)
    const payload = line(sample)

    expect(decoder.push(payload.subarray(0, 40))).toEqual([])
    expect(statsOf(decoder.push(payload.subarray(40)))).toHaveLength(1)
  })

  it('skips a malformed sample rather than ending the stream', () => {
    const decoder = createStatsDecoder(() => 0)
    const frames = decoder.push(Buffer.concat([Buffer.from('{oops}\n'), line(sample)]))

    expect(statsOf(frames)).toHaveLength(1)
  })

  it('emits nothing on flush, since a partial sample is not a sample', () => {
    const decoder = createStatsDecoder(() => 0)

    decoder.push(Buffer.from('{"cpu_stats"'))
    expect(decoder.flush()).toEqual([])
  })
})
