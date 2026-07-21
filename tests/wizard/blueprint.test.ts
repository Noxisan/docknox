import { describe, expect, it, vi } from 'vitest'
import { CATALOGUE, CATALOGUE_BY_ID } from '../../src/shared/catalogue/services'
import { TEMPLATES } from '../../src/shared/catalogue/templates'
import { containerName, slugifyProject } from '../../src/shared/stack-naming'
import {
  findProblems,
  fromCatalogue,
  fromHub,
  generateSecret,
  missingRequirements,
  requiredEnvKeys,
  resolvePlaceholders,
  resolveStack,
  uniqueId
} from '../../src/renderer/src/features/wizard/blueprint'
import type { StackService } from '../../src/shared/types/stack'
import type { CatalogueService } from '../../src/shared/catalogue/services'

/**
 * Looks a block up by id and fails loudly if it is gone.
 *
 * Preferred over a non-null assertion (§10): when a catalogue id is renamed, this names
 * the id that vanished instead of throwing a bare "cannot read property of undefined".
 */
function block(id: string): CatalogueService {
  const service = CATALOGUE_BY_ID.get(id)
  if (service === undefined) throw new Error(`No catalogue block with id "${id}"`)
  return service
}

/**
 * The wizard's blueprint logic (§7, §11).
 *
 * The catalogue is data people will trust — a block that claims to be a working MySQL has
 * to be one — so these tests treat it as an interface, not as fixtures.
 */

/* --------------------------------------------------------------- catalogue data */

describe('catalogue integrity', () => {
  it('has unique ids', () => {
    const ids = CATALOGUE.map((service) => service.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('uses ids the engine will accept as compose service names', () => {
    for (const service of CATALOGUE) {
      expect(service.id).toMatch(/^[a-z0-9][a-z0-9_-]*$/)
    }
  })

  it('pins a tag rather than floating on latest', () => {
    // `latest` moves under you between builds; only images that publish nothing else get it.
    const floating = CATALOGUE.filter((service) => service.tag === 'latest').map((s) => s.id)
    expect(floating).toEqual(['mailpit', 'minio'])
  })

  it('only declares requirements that exist in the catalogue', () => {
    for (const service of CATALOGUE) {
      for (const requirement of service.requires ?? []) {
        expect(CATALOGUE_BY_ID.has(requirement)).toBe(true)
      }
    }
  })

  it('gives every required secret a generator rather than a shipped default', () => {
    for (const service of CATALOGUE) {
      for (const entry of service.env) {
        if (entry.required === true) {
          // A default password in a catalogue is the same password on every machine.
          expect(entry.value).toBe('')
          expect(entry.generate).toBe(true)
        }
      }
    }
  })

  it('marks every password-ish variable secret', () => {
    for (const service of CATALOGUE) {
      for (const entry of service.env) {
        if (/password|secret|token/i.test(entry.key)) {
          expect(entry.secret).toBe(true)
        }
      }
    }
  })

  it('mounts a volume for every service that stores data', () => {
    const stateful = ['mysql', 'mariadb', 'postgres', 'mongodb', 'elasticsearch', 'rabbitmq']
    for (const id of stateful) {
      expect(CATALOGUE_BY_ID.get(id)?.volumes.length).toBeGreaterThan(0)
    }
  })

  it('gives every block a description key', () => {
    for (const service of CATALOGUE) {
      expect(service.descriptionKey).toBe(`wizard.catalogue.${service.id}`)
    }
  })
})

describe('templates', () => {
  it('reference only catalogue services', () => {
    for (const template of TEMPLATES) {
      for (const id of template.serviceIds) {
        expect(CATALOGUE_BY_ID.has(id)).toBe(true)
      }
    }
  })

  it('ships ten of them', () => {
    expect(TEMPLATES).toHaveLength(10)
  })

  it('includes every dependency the chosen services declare', () => {
    // A template that starts phpMyAdmin without a database is a broken first impression.
    for (const template of TEMPLATES) {
      const ids = new Set(template.serviceIds)
      for (const id of template.serviceIds) {
        for (const requirement of CATALOGUE_BY_ID.get(id)?.requires ?? []) {
          expect(ids.has(requirement)).toBe(true)
        }
      }
    }
  })
})

/* ------------------------------------------------------------------- composing */

describe('fromCatalogue', () => {
  it('generates a value for a required secret', () => {
    const mysql = fromCatalogue(block('mysql'))
    const root = mysql.env.find((entry) => entry.key === 'MYSQL_ROOT_PASSWORD')

    expect(root?.value.length).toBeGreaterThanOrEqual(20)
    expect(root?.secret).toBe(true)
  })

  it('gives two stacks different secrets', () => {
    const first = fromCatalogue(block('mysql'))
    const second = fromCatalogue(block('mysql'))

    const value = (service: StackService): string | undefined =>
      service.env.find((entry) => entry.key === 'MYSQL_ROOT_PASSWORD')?.value

    expect(value(first)).not.toBe(value(second))
  })

  it('keeps non-secret defaults as authored', () => {
    const elastic = fromCatalogue(block('elasticsearch'))

    expect(elastic.env.find((entry) => entry.key === 'discovery.type')?.value).toBe('single-node')
  })

  it('carries requirements over as dependencies', () => {
    expect(fromCatalogue(block('phpmyadmin')).dependsOn).toEqual(['mysql'])
  })
})

describe('fromHub', () => {
  it('derives a service id from the repository name', () => {
    expect(fromHub('bitnami/keycloak', new Set()).id).toBe('keycloak')
  })

  it('splits an explicit tag', () => {
    const service = fromHub('nginx:1.27-alpine', new Set())

    expect(service.image).toBe('nginx')
    expect(service.tag).toBe('1.27-alpine')
  })

  it('defaults to latest when no tag is given', () => {
    expect(fromHub('nginx', new Set()).tag).toBe('latest')
  })

  it('does not invent ports or environment for an unknown image', () => {
    const service = fromHub('some/thing', new Set())

    expect(service.ports).toEqual([])
    expect(service.env).toEqual([])
    expect(service.volumes).toEqual([])
  })

  it('avoids colliding with an id already on the canvas', () => {
    expect(fromHub('library/redis', new Set(['redis'])).id).toBe('redis-2')
  })
})

describe('uniqueId', () => {
  it('returns the base when it is free', () => {
    expect(uniqueId('redis', new Set())).toBe('redis')
  })

  it('counts up past taken ids', () => {
    expect(uniqueId('redis', new Set(['redis', 'redis-2']))).toBe('redis-3')
  })
})

/* ---------------------------------------------------------------- placeholders */

describe('resolvePlaceholders', () => {
  const present = new Set(['mysql'])

  it('resolves a reference to the container name that service will have', () => {
    expect(resolvePlaceholders('{{mysql}}', 'shop', present)).toBe(containerName('shop', 'mysql'))
  })

  it('resolves a reference embedded in a URL', () => {
    expect(resolvePlaceholders('http://{{mysql}}:3306', 'shop', present)).toBe(
      `http://${containerName('shop', 'mysql')}:3306`
    )
  })

  it('leaves a reference to an absent service visible rather than blanking it', () => {
    // An empty value looks configured; the unresolved token is honest about the problem.
    expect(resolvePlaceholders('{{postgres}}', 'shop', present)).toBe('{{postgres}}')
  })

  it('leaves plain values alone', () => {
    expect(resolvePlaceholders('single-node', 'shop', present)).toBe('single-node')
  })
})

describe('resolveStack', () => {
  it('wires phpMyAdmin to the MySQL container in the same stack', () => {
    const services = [fromCatalogue(block('mysql')), fromCatalogue(block('phpmyadmin'))]

    const resolved = resolveStack('shop', services)
    const host = resolved[1]?.env.find((entry) => entry.key === 'PMA_HOST')

    expect(host?.value).toBe(containerName('shop', 'mysql'))
  })
})

/* -------------------------------------------------------------------- secrets */

describe('generateSecret', () => {
  it('produces the requested length from the platform CSPRNG', () => {
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues')

    expect(generateSecret(32)).toHaveLength(32)
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })

  it('avoids glyphs that are misread when retyped', () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      expect(generateSecret(64)).not.toMatch(/[0O1lI]/)
    }
  })

  it('does not repeat itself', () => {
    const values = new Set(Array.from({ length: 50 }, () => generateSecret()))
    expect(values.size).toBe(50)
  })
})

/* ----------------------------------------------------------------- validation */

describe('findProblems', () => {
  const required = requiredEnvKeys()
  const mysql = fromCatalogue(block('mysql'))

  it('accepts a stack that is ready to build', () => {
    expect(findProblems('shop', [mysql], required)).toEqual([])
  })

  it('refuses an empty stack', () => {
    expect(findProblems('shop', [], required)).toContainEqual({ kind: 'no-services' })
  })

  it('refuses a project name the engine would reject', () => {
    expect(findProblems('My Stack', [mysql], required)).toContainEqual({ kind: 'invalid-name' })
  })

  it('catches a required secret that was emptied', () => {
    const blanked: StackService = {
      ...mysql,
      env: mysql.env.map((entry) =>
        entry.key === 'MYSQL_ROOT_PASSWORD' ? { ...entry, value: '  ' } : entry
      )
    }

    expect(findProblems('shop', [blanked], required)).toContainEqual({
      kind: 'missing-env',
      serviceId: 'mysql',
      key: 'MYSQL_ROOT_PASSWORD'
    })
  })

  it('accepts a placeholder whose target is in the stack', () => {
    // The catalogue wires services together with these tokens, so a resolvable one is
    // correctness, not a problem to block the build on.
    const stack = [mysql, fromCatalogue(block('phpmyadmin'))]

    expect(findProblems('shop', stack, required)).toEqual([])
  })

  it('catches a reference to a service that is not in the stack', () => {
    const phpmyadmin = fromCatalogue(block('phpmyadmin'))

    const problems = findProblems('shop', [phpmyadmin], required)

    expect(problems).toContainEqual({
      kind: 'unresolved-reference',
      serviceId: 'phpmyadmin',
      key: 'PMA_HOST'
    })
    expect(problems).toContainEqual({
      kind: 'missing-dependency',
      serviceId: 'phpmyadmin',
      dependency: 'mysql'
    })
  })

  it('catches two services fighting over one host port', () => {
    const a = { ...mysql, id: 'db-a' }
    const b = { ...mysql, id: 'db-b' }

    expect(findProblems('shop', [a, b], required)).toContainEqual({
      kind: 'duplicate-host-port',
      hostPort: 3306
    })
  })

  it('allows two services on the same container port when only one publishes', () => {
    const a = { ...mysql, id: 'db-a' }
    const b: StackService = {
      ...mysql,
      id: 'db-b',
      ports: mysql.ports.map((port) => ({
        containerPort: port.containerPort,
        protocol: port.protocol
      }))
    }

    const problems = findProblems('shop', [a, b], required)

    expect(problems.filter((problem) => problem.kind === 'duplicate-host-port')).toEqual([])
  })
})

describe('missingRequirements', () => {
  it('names the database phpMyAdmin needs', () => {
    expect(missingRequirements([fromCatalogue(block('phpmyadmin'))])).toEqual(['mysql'])
  })

  it('is satisfied once the dependency is present', () => {
    const services = [fromCatalogue(block('phpmyadmin')), fromCatalogue(block('mysql'))]

    expect(missingRequirements(services)).toEqual([])
  })
})

describe('slugifyProject', () => {
  it('lowercases and replaces separators', () => {
    expect(slugifyProject('My Shop Stack')).toBe('my-shop-stack')
  })

  it('trims leading and trailing dashes the engine would reject', () => {
    expect(slugifyProject('  --Shop--  ')).toBe('shop')
  })
})
