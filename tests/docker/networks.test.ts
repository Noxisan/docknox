import { describe, expect, it } from 'vitest'
import {
  countNetworkUsage,
  createNetworkService,
  isPredefined,
  mapNetwork,
  type RawNetwork
} from '../../src/main/docker/networks'
import { DangerGuard } from '../../src/main/docker/guard/danger-guard'
import type { EngineHandle } from '../../src/main/docker/connection'
import type { NetworkSummary } from '../../src/shared/types/network'

/**
 * Network service (§6, §7, §11).
 *
 * Removing a network loses no data but cuts running containers off from each other, so
 * what is pinned here is that the plan says who gets disconnected, and that the engine's
 * own networks are never offered for removal in the first place.
 */

const rawNetwork: RawNetwork = {
  Id: 'f1e2d3c4b5a697887766554433221100ffeeddccbbaa99887766554433221100',
  Name: 'shop_default',
  Driver: 'bridge',
  Scope: 'local',
  Internal: false,
  EnableIPv6: false,
  Created: '2026-06-01T10:00:00Z',
  Labels: { 'com.docker.compose.project': 'shop' },
  IPAM: { Config: [{ Subnet: '172.20.0.0/16', Gateway: '172.20.0.1' }] }
}

describe('isPredefined', () => {
  it('knows the three networks the engine ships with', () => {
    expect(isPredefined('bridge')).toBe(true)
    expect(isPredefined('host')).toBe(true)
    expect(isPredefined('none')).toBe(true)
  })

  it('does not claim a custom network is built in', () => {
    expect(isPredefined('shop_default')).toBe(false)
    // A network merely named like one is still the user's.
    expect(isPredefined('bridge-2')).toBe(false)
  })
})

describe('countNetworkUsage', () => {
  it('maps networks to the containers attached to them', () => {
    const usage = countNetworkUsage([
      { Names: ['/shop-web-1'], NetworkSettings: { Networks: { shop_default: {} } } },
      {
        Names: ['/shop-db-1'],
        NetworkSettings: { Networks: { shop_default: {}, bridge: {} } }
      }
    ])

    expect(usage.get('shop_default')).toEqual(['shop-web-1', 'shop-db-1'])
    expect(usage.get('bridge')).toEqual(['shop-db-1'])
  })

  it('survives a container with no network settings', () => {
    expect(countNetworkUsage([{ Names: ['/lonely'] }]).size).toBe(0)
  })
})

describe('mapNetwork', () => {
  it('maps a compose network onto the view model', () => {
    const network = mapNetwork(rawNetwork)

    expect(network.name).toBe('shop_default')
    expect(network.shortId).toBe('f1e2d3c4b5a6')
    expect(network.compose).toBe('shop')
    expect(network.createdAtMs).toBe(Date.parse('2026-06-01T10:00:00Z'))
    expect(network.predefined).toBe(false)
  })

  it('reads subnets and their gateways', () => {
    expect(mapNetwork(rawNetwork).subnets).toEqual([
      { subnet: '172.20.0.0/16', gateway: '172.20.0.1' }
    ])
  })

  it('drops an IPAM entry with no subnet rather than emitting a blank row', () => {
    const network = mapNetwork({ ...rawNetwork, IPAM: { Config: [{ Gateway: '10.0.0.1' }] } })

    expect(network.subnets).toEqual([])
  })

  it('reports attachment from the container list', () => {
    const usage = new Map([['shop_default', ['shop-web-1']]])

    expect(mapNetwork(rawNetwork, usage).attached).toEqual(['shop-web-1'])
    expect(mapNetwork(rawNetwork, usage).inUse).toBe(true)
  })

  it('flags an internal network, which has no route out', () => {
    expect(mapNetwork({ ...rawNetwork, Internal: true }).internal).toBe(true)
  })

  it('marks the engine networks as predefined', () => {
    expect(mapNetwork({ ...rawNetwork, Name: 'bridge', Labels: null }).predefined).toBe(true)
  })

  it('survives an empty payload', () => {
    const network = mapNetwork({})

    expect(network.name).toBe('')
    expect(network.driver).toBe('bridge')
    expect(network.subnets).toEqual([])
  })
})

/* -------------------------------------------------------------- guarded removal */

function fakeHandle(failOn?: string): { handle: EngineHandle; removed: string[] } {
  const removed: string[] = []

  const handle = {
    client: {
      getNetwork: (id: string) => ({
        remove: async () => {
          if (id === failOn)
            throw Object.assign(new Error('network has active endpoints'), { statusCode: 403 })
          removed.push(id)
        }
      })
    }
  } as unknown as EngineHandle

  return { handle, removed }
}

const busy = mapNetwork(rawNetwork, new Map([['shop_default', ['shop-web-1', 'shop-db-1']]]))
const idle = mapNetwork({ ...rawNetwork, Id: 'aaaa1111', Name: 'old_default', Labels: null })
const bridge = mapNetwork({ ...rawNetwork, Id: 'bbbb2222', Name: 'bridge', Labels: null })
const known: readonly NetworkSummary[] = [busy, idle, bridge]

describe('network removal is guarded', () => {
  it('does not touch the engine when a plan is only proposed', () => {
    const guard = new DangerGuard()
    const service = createNetworkService(guard)
    const { handle, removed } = fakeHandle()

    service.proposeRemove(handle, { ids: [idle.id] }, known)

    expect(removed).toEqual([])
    expect(guard.pendingCount()).toBe(1)
  })

  it('names the containers that would be disconnected', () => {
    const service = createNetworkService(new DangerGuard())
    const { handle } = fakeHandle()

    const plan = service.proposeRemove(handle, { ids: [busy.id] }, known)

    expect(plan.summaryKey).toBe('danger.network.removeInUse')
    expect(plan.summaryParams['containers']).toBe('shop-web-1, shop-db-1')
  })

  it('does not claim a network removal destroys data', () => {
    const service = createNetworkService(new DangerGuard())
    const { handle } = fakeHandle()

    const plan = service.proposeRemove(handle, { ids: [busy.id, idle.id] }, known)

    // Overstating this would blunt the warning that matters on volumes (§7).
    expect(plan.destroysData).toBe(false)
    expect(plan.targets.every((target) => !target.destroysData)).toBe(true)
  })

  it('refuses to plan a removal of an engine network', () => {
    const service = createNetworkService(new DangerGuard())
    const { handle } = fakeHandle()

    const plan = service.proposeRemove(handle, { ids: [bridge.id, idle.id] }, known)

    // Offering `bridge` and then reporting the engine's refusal is worse than not offering.
    expect(plan.targets.map((target) => target.id)).toEqual([idle.id])
  })

  it('removes exactly the confirmed networks', async () => {
    const guard = new DangerGuard()
    const service = createNetworkService(guard)
    const { handle, removed } = fakeHandle()

    const plan = service.proposeRemove(handle, { ids: [idle.id] }, known)
    const outcome = await guard.confirm(plan.token)

    expect(removed).toEqual([idle.id])
    expect(outcome.ok && outcome.value.succeeded).toEqual([idle.id])
  })

  it('reports the engine refusing a network that gained an endpoint', async () => {
    const guard = new DangerGuard()
    const service = createNetworkService(guard)
    const { handle } = fakeHandle(busy.id)

    const plan = service.proposeRemove(handle, { ids: [busy.id, idle.id] }, known)
    const outcome = await guard.confirm(plan.token)

    expect(outcome.ok).toBe(true)
    if (outcome.ok) {
      expect(outcome.value.failed.map((f) => f.id)).toEqual([busy.id])
      expect(outcome.value.succeeded).toEqual([idle.id])
    }
  })
})

describe('network prune', () => {
  it('takes only custom networks with nothing attached', () => {
    const service = createNetworkService(new DangerGuard())
    const { handle } = fakeHandle()

    const plan = service.proposePrune(handle, known)

    expect(plan.targets.map((target) => target.id)).toEqual([idle.id])
    expect(plan.summaryKey).toBe('danger.network.prune')
  })

  it('deletes exactly what it enumerated', async () => {
    const guard = new DangerGuard()
    const service = createNetworkService(guard)
    const { handle, removed } = fakeHandle()

    const plan = service.proposePrune(handle, known)
    await guard.confirm(plan.token)

    expect(removed).toEqual([idle.id])
  })

  it('deletes nothing when cancelled', async () => {
    const guard = new DangerGuard()
    const service = createNetworkService(guard)
    const { handle, removed } = fakeHandle()

    const plan = service.proposePrune(handle, known)
    guard.cancel(plan.token)

    expect((await guard.confirm(plan.token)).ok).toBe(false)
    expect(removed).toEqual([])
  })
})

describe('network list', () => {
  it('joins networks with the containers attached to them', async () => {
    const service = createNetworkService(new DangerGuard())
    const handle = {
      client: {
        listNetworks: async () => [rawNetwork],
        listContainers: async () => [
          { Names: ['/shop-web-1'], NetworkSettings: { Networks: { shop_default: {} } } }
        ]
      }
    } as unknown as EngineHandle

    const result = await service.list(handle)

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value[0]?.attached).toEqual(['shop-web-1'])
  })

  it('returns a typed error when the socket is gone', async () => {
    const service = createNetworkService(new DangerGuard())
    const handle = {
      client: {
        listNetworks: async () => {
          throw Object.assign(new Error('connect ENOENT'), { code: 'ENOENT' })
        },
        listContainers: async () => []
      }
    } as unknown as EngineHandle

    const result = await service.list(handle)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.category).toBe('connection')
  })
})

describe('network create', () => {
  it('creates the network, inspects it once, and maps the result', async () => {
    const options: { Name?: string; Internal?: boolean }[] = []
    const handle = {
      client: {
        createNetwork: async (opts: { Name?: string; Internal?: boolean }) => {
          options.push(opts)
          return {
            inspect: async () => ({
              Id: 'net123456789abc',
              Name: opts.Name,
              Driver: 'bridge',
              Internal: opts.Internal,
              Scope: 'local'
            })
          }
        }
      }
    } as unknown as EngineHandle

    const service = createNetworkService(new DangerGuard())
    const result = await service.create(handle, { name: 'app-net', internal: true })

    expect(options).toEqual([{ Name: 'app-net', Internal: true, CheckDuplicate: true }])
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.name).toBe('app-net')
      expect(result.value.shortId).toBe('net123456789')
      expect(result.value.internal).toBe(true)
      expect(result.value.attached).toEqual([])
      expect(result.value.inUse).toBe(false)
    }
  })

  it('surfaces an engine failure as an error result rather than throwing', async () => {
    const handle = {
      client: {
        createNetwork: async () => {
          throw Object.assign(new Error('network with name app-net already exists'), {
            statusCode: 409
          })
        }
      }
    } as unknown as EngineHandle

    const service = createNetworkService(new DangerGuard())
    const result = await service.create(handle, { name: 'app-net', internal: false })
    expect(result.ok).toBe(false)
  })
})

describe('network connect and disconnect', () => {
  function connectHandle(): {
    handle: EngineHandle
    connected: { id: string; opts: { Container?: string } }[]
    disconnected: { id: string; opts: { Container?: string } }[]
  } {
    const connected: { id: string; opts: { Container?: string } }[] = []
    const disconnected: { id: string; opts: { Container?: string } }[] = []
    const handle = {
      client: {
        getNetwork: (id: string) => ({
          connect: async (opts: { Container?: string }) => {
            connected.push({ id, opts })
          },
          disconnect: async (opts: { Container?: string }) => {
            disconnected.push({ id, opts })
          }
        })
      }
    } as unknown as EngineHandle
    return { handle, connected, disconnected }
  }

  it('attaches a container to the network', async () => {
    const service = createNetworkService(new DangerGuard())
    const { handle, connected } = connectHandle()

    const result = await service.connect(handle, { networkId: 'net1', containerId: 'web' })

    expect(result.ok).toBe(true)
    expect(connected).toEqual([{ id: 'net1', opts: { Container: 'web' } }])
  })

  it('detaches a container from the network', async () => {
    const service = createNetworkService(new DangerGuard())
    const { handle, disconnected } = connectHandle()

    const result = await service.disconnect(handle, { networkId: 'net1', containerId: 'web' })

    expect(result.ok).toBe(true)
    expect(disconnected).toEqual([{ id: 'net1', opts: { Container: 'web' } }])
  })

  it('surfaces a connect failure as an error result rather than throwing', async () => {
    const service = createNetworkService(new DangerGuard())
    const handle = {
      client: {
        getNetwork: () => ({
          connect: async () => {
            throw Object.assign(new Error('no such container'), { statusCode: 404 })
          }
        })
      }
    } as unknown as EngineHandle

    const result = await service.connect(handle, { networkId: 'net1', containerId: 'ghost' })
    expect(result.ok).toBe(false)
  })
})
