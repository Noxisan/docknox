import { Globe, HardDrive, ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useConnectionStore } from '@renderer/store/connection'

/**
 * Explicit engine selection (§7).
 *
 * Every entry is a deliberate click. Remote engines are labelled as such rather than
 * sitting anonymously in the list, because connecting to one is a meaningfully different
 * decision from using the local socket.
 */
export function ContextPicker(): ReactNode {
  const { t } = useTranslation()
  const contexts = useConnectionStore((s) => s.contexts)
  const connect = useConnectionStore((s) => s.connect)
  const status = useConnectionStore((s) => s.state.status)

  return (
    <ul className="flex flex-col gap-2">
      {contexts.map((context) => {
        const socket =
          context.transport.kind === 'unix'
            ? context.transport.socketPath
            : `${context.transport.host}:${context.transport.port}`

        return (
          <li key={context.id}>
            <button
              type="button"
              disabled={status === 'connecting'}
              onClick={() => void connect(context.id)}
              aria-label={t('connection.connectTo', { name: context.name })}
              className="flex w-full items-center gap-3 rounded-md border border-border-subtle bg-surface-raised px-3 py-2 text-start transition-colors hover:border-accent hover:bg-surface-overlay disabled:cursor-not-allowed disabled:opacity-60"
            >
              {context.isLocal ? (
                <HardDrive
                  size={ICON_SIZE.inline}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                  className="text-text-muted"
                />
              ) : (
                <Globe
                  size={ICON_SIZE.inline}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                  className="text-accent"
                />
              )}

              <span className="flex min-w-0 flex-col">
                <span className="flex items-center gap-1.5 font-medium text-text-primary">
                  {context.name}
                  {context.isRootless ? (
                    <ShieldCheck
                      size={12}
                      strokeWidth={ICON_STROKE}
                      aria-label={t('connection.rootless')}
                      className="text-status-running"
                    />
                  ) : null}
                </span>
                <span className="dk-mono truncate text-[11px] text-text-muted">{socket}</span>
                {!context.isLocal ? (
                  <span className="text-[11px] text-accent">{t('connection.remoteWarning')}</span>
                ) : null}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
