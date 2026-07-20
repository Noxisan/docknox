import { CircleAlert, Globe, LoaderCircle, Plug, ShieldCheck, Unplug } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConnectionState } from '@shared/types/engine'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useConnectionStore } from '@renderer/store/connection'
import { useDockerErrorMessage } from './useDockerErrorMessage'

interface Presentation {
  readonly icon: LucideIcon
  readonly colour: string
  readonly labelKey: string
  readonly spin: boolean
}

/** Status is always icon + colour + text, never colour alone (§9). */
function presentationFor(state: ConnectionState): Presentation {
  switch (state.status) {
    case 'connected':
      return {
        icon: Plug,
        colour: 'text-status-running',
        labelKey: 'connection.connected',
        spin: false
      }
    case 'connecting':
      return {
        icon: LoaderCircle,
        colour: 'text-accent',
        labelKey: 'connection.connecting',
        spin: true
      }
    case 'error':
      return {
        icon: CircleAlert,
        colour: 'text-status-error',
        labelKey: 'connection.failed',
        spin: false
      }
    case 'disconnected':
      return {
        icon: Unplug,
        colour: 'text-text-muted',
        labelKey: 'connection.disconnected',
        spin: false
      }
  }
}

/**
 * The always-visible engine indicator (§7, §9).
 *
 * A remote engine gets its own icon and accent treatment so it can never be mistaken at a
 * glance for the local socket.
 */
export function ConnectionIndicator(): ReactNode {
  const { t } = useTranslation()
  const state = useConnectionStore((s) => s.state)
  const describeError = useDockerErrorMessage()
  const { icon: Icon, colour, labelKey, spin } = presentationFor(state)

  const context = 'context' in state ? state.context : undefined
  const isRemote = context !== undefined && !context.isLocal

  return (
    <div
      className={`rounded-md border p-3 ${
        isRemote ? 'border-accent bg-surface-overlay' : 'border-border-subtle bg-surface-raised'
      }`}
    >
      <div className="flex items-center gap-2">
        <Icon
          size={ICON_SIZE.inline}
          strokeWidth={ICON_STROKE}
          className={`${colour} ${spin ? 'animate-spin' : ''}`}
          aria-hidden="true"
        />
        <span className={`font-medium ${colour}`}>{t(labelKey)}</span>
      </div>

      {context !== undefined ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted">
          {isRemote ? (
            <Globe size={12} strokeWidth={ICON_STROKE} aria-hidden="true" className="text-accent" />
          ) : null}
          <span className="dk-mono">{context.name}</span>
          {context.isRootless ? (
            <span className="inline-flex items-center gap-1 rounded-sm bg-surface-overlay px-1.5 py-0.5">
              <ShieldCheck size={11} strokeWidth={ICON_STROKE} aria-hidden="true" />
              {t('connection.rootless')}
            </span>
          ) : null}
        </div>
      ) : null}

      {state.status === 'connected' ? (
        <p className="dk-mono mt-1 text-[11px] text-text-muted">
          {t('connection.engineSummary', {
            version: state.engine.serverVersion,
            api: state.engine.apiVersion
          })}
        </p>
      ) : null}

      {state.status === 'error' ? (
        <p className="mt-1 text-[11px] text-text-muted">{describeError(state.error)}</p>
      ) : null}
    </div>
  )
}
