import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Guards a silent, total failure mode (§8).
 *
 * Preload scripts run sandboxed, where `require` resolves Electron's built-ins and nothing
 * else — a relative require throws, the bridge is never exposed, and the app comes up as a
 * blank window with no error anyone will see. Bundlers produce exactly that shape the
 * moment two preload entries share an import and the shared code is hoisted into a chunk.
 *
 * So every preload bundle must be self-contained. This runs after a build because that is
 * the only place the invariant is observable.
 */

const preloadDir = join(process.cwd(), 'out', 'preload')

if (!existsSync(preloadDir)) {
  console.error('verify-preload: out/preload is missing — run the build first.')
  process.exit(1)
}

const entries = readdirSync(preloadDir, { withFileTypes: true })
const offenders = []

for (const entry of entries) {
  if (entry.isDirectory()) {
    // A chunk directory next to the entries means shared code was hoisted out of them.
    offenders.push(`${entry.name}/ (bundler emitted a shared chunk directory)`)
    continue
  }
  if (!entry.name.endsWith('.js')) continue

  const source = readFileSync(join(preloadDir, entry.name), 'utf8')
  const relativeRequire = /require\(\s*["'](\.[^"']*)["']\s*\)/.exec(source)
  const relativeImport = /\bfrom\s*["'](\.[^"']*)["']/.exec(source)
  const offending = relativeRequire?.[1] ?? relativeImport?.[1]

  if (offending !== undefined) {
    offenders.push(`${entry.name} loads "${offending}" at runtime`)
  }
}

if (offenders.length > 0) {
  console.error(
    [
      'verify-preload: preload bundles must be self-contained.',
      ...offenders.map((offender) => `  - ${offender}`),
      '',
      'A sandboxed preload cannot resolve a relative path, so this would expose no bridge',
      'at all. Keep imports shared between preload entries type-only.'
    ].join('\n')
  )
  process.exit(1)
}

console.log(`verify-preload: ${entries.length} preload bundle(s) are self-contained.`)
