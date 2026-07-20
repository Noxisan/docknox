import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DangerGuard,
  PLAN_TTL_MS,
  type DangerExecutor
} from '../../src/main/docker/guard/danger-guard'
import type { DangerTarget } from '@shared/types/danger'
import { ok } from '@shared/types/result'

/**
 * The safety core (§7, §11).
 *
 * The property under test is blunt: a destructive executor must be unreachable without a
 * valid, unused, unexpired confirmation. Every test here is a way of trying to reach it
 * anyway.
 */

function target(id: string, destroysData = false): DangerTarget {
  return { id, label: `container-${id}`, detail: 'nginx:latest', destroysData }
}

describe('DangerGuard', () => {
  let guard: DangerGuard
  let execute: ReturnType<typeof vi.fn<DangerExecutor>>

  beforeEach(() => {
    guard = new DangerGuard()
    execute = vi.fn<DangerExecutor>(async () =>
      ok({ kind: 'container.remove' as const, succeeded: ['a'], failed: [] })
    )
  })

  const proposal = {
    kind: 'container.remove' as const,
    targets: [target('a')],
    summaryKey: 'danger.container.remove'
  }

  it('does not execute when a plan is only proposed', async () => {
    guard.propose(proposal, execute)

    // Give any stray async path a chance to run before asserting.
    await Promise.resolve()
    expect(execute).not.toHaveBeenCalled()
  })

  it('executes exactly once on a valid confirmation', async () => {
    const plan = guard.propose(proposal, execute)
    const result = await guard.confirm(plan.token)

    expect(execute).toHaveBeenCalledTimes(1)
    expect(result.ok).toBe(true)
  })

  it('refuses an unknown token without executing', async () => {
    guard.propose(proposal, execute)
    const result = await guard.confirm('11111111-2222-3333-4444-555555555555')

    expect(execute).not.toHaveBeenCalled()
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatchObject({ kind: 'unknown-token' })
  })

  it('refuses to replay a used token', async () => {
    const plan = guard.propose(proposal, execute)
    await guard.confirm(plan.token)
    const replay = await guard.confirm(plan.token)

    expect(execute).toHaveBeenCalledTimes(1)
    expect(replay.ok).toBe(false)
    if (!replay.ok) expect(replay.error).toMatchObject({ kind: 'unknown-token' })
  })

  it('does not execute twice when two confirmations race', async () => {
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const slow = vi.fn<DangerExecutor>(async () => {
      await gate
      return ok({ kind: 'container.remove' as const, succeeded: [], failed: [] })
    })

    const plan = guard.propose(proposal, slow)
    const first = guard.confirm(plan.token)
    const second = guard.confirm(plan.token)

    release?.()
    const [, secondResult] = await Promise.all([first, second])

    expect(slow).toHaveBeenCalledTimes(1)
    expect(secondResult.ok).toBe(false)
    if (!secondResult.ok) expect(secondResult.error).toMatchObject({ kind: 'already-used' })
  })

  it('refuses an expired plan without executing', async () => {
    let now = 1_000_000
    const clocked = new DangerGuard(() => now)
    const plan = clocked.propose(proposal, execute)

    now += PLAN_TTL_MS + 1
    const result = await clocked.confirm(plan.token)

    expect(execute).not.toHaveBeenCalled()
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatchObject({ kind: 'expired' })
  })

  it('does not execute a cancelled plan', async () => {
    const plan = guard.propose(proposal, execute)
    guard.cancel(plan.token)
    const result = await guard.confirm(plan.token)

    expect(execute).not.toHaveBeenCalled()
    expect(result.ok).toBe(false)
  })

  it('enumerates every target in the plan', () => {
    const plan = guard.propose(
      { ...proposal, targets: [target('a'), target('b'), target('c')] },
      execute
    )

    expect(plan.targets).toHaveLength(3)
    expect(plan.targets.map((t) => t.label)).toEqual(['container-a', 'container-b', 'container-c'])
  })

  it('derives data loss from the targets rather than trusting a flag', () => {
    expect(guard.propose(proposal, execute).destroysData).toBe(false)

    const withData = guard.propose(
      { ...proposal, targets: [target('a'), target('b', true)] },
      execute
    )
    expect(withData.destroysData).toBe(true)
  })

  it('mints a distinct token per proposal', () => {
    const first = guard.propose(proposal, execute)
    const second = guard.propose(proposal, execute)

    expect(first.token).not.toBe(second.token)
  })

  it('releases the plan once confirmed, leaving nothing pending', async () => {
    const plan = guard.propose(proposal, execute)
    expect(guard.pendingCount()).toBe(1)

    await guard.confirm(plan.token)
    expect(guard.pendingCount()).toBe(0)
  })

  it('releases the plan even when the executor throws', async () => {
    const boom = vi.fn<DangerExecutor>(async () => {
      throw new Error('engine exploded')
    })
    const plan = guard.propose(proposal, boom)

    await expect(guard.confirm(plan.token)).rejects.toThrow('engine exploded')
    expect(guard.pendingCount()).toBe(0)
  })

  it('evicts expired plans instead of accumulating them', () => {
    let now = 1_000_000
    const clocked = new DangerGuard(() => now)
    clocked.propose(proposal, execute)
    clocked.propose(proposal, execute)
    expect(clocked.pendingCount()).toBe(2)

    now += PLAN_TTL_MS + 1
    expect(clocked.pendingCount()).toBe(0)
  })

  it('does not surface an expired plan through peek', () => {
    let now = 1_000_000
    const clocked = new DangerGuard(() => now)
    const plan = clocked.propose(proposal, execute)

    expect(clocked.peek(plan.token)).toBeDefined()
    now += PLAN_TTL_MS + 1
    expect(clocked.peek(plan.token)).toBeUndefined()
  })
})
