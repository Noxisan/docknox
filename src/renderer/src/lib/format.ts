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
