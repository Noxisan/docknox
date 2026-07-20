import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ConnectionIndicator } from '@renderer/features/connection/ConnectionIndicator'
import { ICON_SIZE, ICON_STROKE, RESOURCE_ICONS, type ResourceKind } from './resource-icons'

/**
 * Resource navigation plus the always-visible engine indicator (§9).
 *
 * Only `system` is wired up so far; the remaining entries are shown disabled rather than
 * hidden, so the shape of the app is legible while the domain services are still being
 * built.
 */
const NAV_ORDER: readonly ResourceKind[] = [
  'containers',
  'images',
  'volumes',
  'networks',
  'compose',
  'system'
]

const AVAILABLE: ReadonlySet<ResourceKind> = new Set<ResourceKind>(['containers', 'system'])

interface SidebarProps {
  readonly active: ResourceKind
  readonly onSelect: (kind: ResourceKind) => void
}

export function Sidebar({ active, onSelect }: SidebarProps): ReactNode {
  const { t } = useTranslation()

  return (
    <nav
      aria-label={t('nav.section')}
      className="flex w-60 shrink-0 flex-col border-e border-border-subtle bg-surface-raised"
    >
      <div className="px-4 py-4">
        <span className="dk-mono text-sm font-semibold tracking-tight text-text-primary">
          docknox
        </span>
      </div>

      <ul className="flex flex-1 flex-col gap-0.5 px-2">
        {NAV_ORDER.map((kind) => {
          const Icon = RESOURCE_ICONS[kind]
          const enabled = AVAILABLE.has(kind)
          const isActive = enabled && kind === active

          return (
            <li key={kind}>
              <button
                type="button"
                disabled={!enabled}
                aria-current={isActive ? 'page' : undefined}
                title={enabled ? undefined : t('nav.notYetAvailable')}
                onClick={() => {
                  onSelect(kind)
                }}
                className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-start transition-colors ${
                  isActive
                    ? 'bg-surface-overlay text-text-primary'
                    : 'text-text-muted hover:bg-surface-overlay hover:text-text-primary'
                } disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-text-muted`}
              >
                <Icon size={ICON_SIZE.nav} strokeWidth={ICON_STROKE} aria-hidden="true" />
                {t(`nav.${kind}`)}
              </button>
            </li>
          )
        })}
      </ul>

      <div className="p-2">
        <ConnectionIndicator />
      </div>
    </nav>
  )
}
