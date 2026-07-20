const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] as const

/**
 * Formats a byte count for display. Unit symbols are intentionally not translated — they
 * are conventional across locales — but the number itself is locale-formatted.
 */
export function formatBytes(bytes: number, locale: string): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return `0 ${UNITS[0]}`

  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), UNITS.length - 1)
  const value = bytes / 1024 ** exponent
  const unit = UNITS[exponent] ?? UNITS[0]
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: value < 10 && exponent > 0 ? 1 : 0
  }).format(value)

  return `${formatted} ${unit}`
}

export function formatCount(value: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(value)
}

/** Truncates long identifiers (image digests, engine IDs) to the conventional short form. */
export function shortId(id: string): string {
  const withoutPrefix = id.includes(':') ? (id.split(':')[1] ?? id) : id
  return withoutPrefix.slice(0, 12)
}

const RELATIVE_UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
  ['year', 365 * 24 * 60 * 60 * 1000],
  ['month', 30 * 24 * 60 * 60 * 1000],
  ['day', 24 * 60 * 60 * 1000],
  ['hour', 60 * 60 * 1000],
  ['minute', 60 * 1000],
  ['second', 1000]
]

/**
 * Formats a timestamp as a locale-aware relative age ("3 hours ago").
 * Returns undefined for the engine's zero timestamp, which means "never", not 1970.
 */
export function formatRelativeTime(
  timestampMs: number,
  locale: string,
  now = Date.now()
): string | undefined {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return undefined

  const deltaMs = timestampMs - now
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })

  for (const [unit, ms] of RELATIVE_UNITS) {
    if (Math.abs(deltaMs) >= ms) {
      return formatter.format(Math.round(deltaMs / ms), unit)
    }
  }
  return formatter.format(0, 'second')
}

/** Renders a port mapping the way the docker CLI does: "8080→80/tcp". */
export function formatPort(port: {
  privatePort: number
  publicPort?: number
  protocol: string
}): string {
  const suffix = `${port.privatePort}/${port.protocol}`
  return port.publicPort === undefined ? suffix : `${port.publicPort}→${suffix}`
}
