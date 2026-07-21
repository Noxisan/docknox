import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import en from '../../src/renderer/src/i18n/locales/en.json'
import de from '../../src/renderer/src/i18n/locales/de.json'

/**
 * Locale completeness (§10 — no hardcoded user-facing strings).
 *
 * A missing translation key is invisible to the type checker, the linter and every other
 * test: i18next simply renders the key itself, so the UI quietly says `panel.exec` instead
 * of "Terminal". That has already happened once. These tests make it impossible to ship
 * again without noticing.
 */

type Tree = Record<string, unknown>

/** Flattens to dotted paths, stopping at leaves so plural suffixes stay comparable. */
function paths(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix.length === 0 ? key : `${prefix}.${key}`
    return typeof value === 'object' && value !== null ? paths(value as Tree, path) : [path]
  })
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return path.endsWith('.ts') || path.endsWith('.tsx') ? [path] : []
  })
}

/** Static `t('some.key')` calls. Template literals are resolved at runtime and skipped. */
function usedKeys(): Map<string, string[]> {
  const used = new Map<string, string[]>()

  for (const file of sourceFiles(join(process.cwd(), 'src/renderer/src'))) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(/\bt\(\s*'([a-zA-Z][\w.-]*)'/g)) {
      const key = match[1]
      if (key === undefined) continue
      used.set(key, [...(used.get(key) ?? []), file])
    }
  }

  return used
}

const englishPaths = new Set(paths(en as Tree))

/** i18next resolves `key` from `key_one`/`key_other`, so a plural family counts as present. */
function isDefined(key: string): boolean {
  return englishPaths.has(key) || englishPaths.has(`${key}_one`) || englishPaths.has(`${key}_other`)
}

describe('locale files', () => {
  it('define the same keys in English and German', () => {
    const german = new Set(paths(de as Tree))

    const missingInGerman = [...englishPaths].filter((key) => !german.has(key))
    const missingInEnglish = [...german].filter((key) => !englishPaths.has(key))

    expect({ missingInGerman, missingInEnglish }).toEqual({
      missingInGerman: [],
      missingInEnglish: []
    })
  })

  it('carry no empty strings', () => {
    const blank = paths(en as Tree).filter((path) => {
      const value = path.split('.').reduce<unknown>((node, key) => (node as Tree)?.[key], en)
      return typeof value === 'string' && value.trim().length === 0
    })

    expect(blank).toEqual([])
  })
})

describe('translation keys used in the renderer', () => {
  it('all resolve to a string', () => {
    const missing = [...usedKeys()]
      .filter(([key]) => !isDefined(key))
      .map(([key, files]) => `${key} (${files.map((f) => f.split('/').pop()).join(', ')})`)

    // Anything listed here would render as its own key in the interface.
    expect(missing).toEqual([])
  })

  it('found a meaningful number of keys, so the scan itself still works', () => {
    // Guards against the regex silently matching nothing after a refactor, which would
    // turn the test above into a permanent pass.
    expect(usedKeys().size).toBeGreaterThan(100)
  })
})
