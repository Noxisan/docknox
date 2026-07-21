import { PackagePlus } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ConnectionIndicator } from '@renderer/features/connection/ConnectionIndicator'
import { useWizardStore } from '@renderer/store/wizard'
import logoUrl from '@renderer/assets/logo.png'
import { ICON_SIZE, ICON_STROKE, RESOURCE_ICONS, type ResourceKind } from './resource-icons'

/**
 * Resource navigation, the one creative action, and the always-visible engine (§9).
 *
 * Grouped rather than listed flat: what you *run* is a different kind of thing from what
 * you *store* and from the machine itself, and a labelled group says so at a glance where
 * six identical rows do not.
 */
const GROUPS: readonly { readonly labelKey: string; readonly items: readonly ResourceKind[] }[] = [
  { labelKey: 'nav.groups.workloads', items: ['containers', 'compose'] },
  { labelKey: 'nav.groups.resources', items: ['images', 'volumes', 'networks'] },
  { labelKey: 'nav.groups.engine', items: ['system'] }
]

function NavItem({
  kind,
  active,
  onSelect
}: {
  kind: ResourceKind
  active: boolean
  onSelect: (kind: ResourceKind) => void
}): ReactNode {
  const { t } = useTranslation()
  const Icon = RESOURCE_ICONS[kind]

  return (
    <li>
      <button
        type="button"
        aria-current={active ? 'page' : undefined}
        onClick={() => {
          onSelect(kind)
        }}
        className={`group relative flex w-full items-center gap-3 rounded-lg py-2 pe-3 ps-3.5 text-[13px] transition-colors ${
          active
            ? 'bg-surface-overlay font-medium text-text-primary'
            : 'text-text-muted hover:bg-surface-overlay/60 hover:text-text-primary'
        }`}
      >
        {/* An accent edge on the active item, so the current page is legible from the shape
            of the row and not from a background tint alone (§9). */}
        <span
          aria-hidden="true"
          className={`absolute inset-y-1.5 start-0 w-0.5 rounded-full transition-colors ${
            active ? 'bg-accent' : 'bg-transparent'
          }`}
        />
        <Icon
          size={ICON_SIZE.nav}
          strokeWidth={ICON_STROKE}
          aria-hidden="true"
          className={active ? 'text-accent' : 'text-text-muted group-hover:text-text-primary'}
        />
        {t(`nav.${kind}`)}
      </button>
    </li>
  )
}

interface SidebarProps {
  readonly active: ResourceKind
  readonly onSelect: (kind: ResourceKind) => void
}

export function Sidebar({ active, onSelect }: SidebarProps): ReactNode {
  const { t } = useTranslation()
  const openWizard = useWizardStore((s) => s.openWizard)

  return (
    <nav
      aria-label={t('nav.section')}
      className="flex w-60 shrink-0 flex-col border-e border-border-subtle bg-surface-raised"
    >
      {/* The mark is centred and given room: it is the one piece of brand in the app, and
          crowding it into a corner is what made it read as pasted on. */}
      <div className="flex justify-center border-b border-border-subtle px-4 py-5">
        <img
          src={logoUrl}
          alt="docknox"
          draggable={false}
          className="w-32 max-w-full select-none"
        />
      </div>

      {/* Creating something is not navigation, so it sits above the list and apart from it,
          carrying the emerald the app already uses for a healthy container. */}
      <div className="px-3 pb-1 pt-4">
        <button
          type="button"
          onClick={openWizard}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-status-running/12 py-2.5 text-[13px] font-medium text-status-running ring-1 ring-inset ring-status-running/30 transition-colors hover:bg-status-running/20 hover:ring-status-running/60"
        >
          <PackagePlus size={ICON_SIZE.nav} strokeWidth={ICON_STROKE} aria-hidden="true" />
          {t('wizard.newStack')}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {GROUPS.map((group, index) => (
          <section key={group.labelKey} className={index === 0 ? '' : 'mt-5'}>
            <h2 className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-muted/80">
              {t(group.labelKey)}
            </h2>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((kind) => (
                <NavItem key={kind} kind={kind} active={kind === active} onSelect={onSelect} />
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="border-t border-border-subtle p-3">
        <ConnectionIndicator />
      </div>
    </nav>
  )
}
