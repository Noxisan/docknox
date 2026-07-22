import { Unplug, Waypoints, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ContainerSummary } from '@shared/types/container'
import type { NetworkSummary } from '@shared/types/network'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'

/**
 * Attaching and detaching containers on one network (§1).
 *
 * Attachment is read from the containers themselves — a container lists the networks it is on
 * — so the two lists here are always the engine's truth, re-read after every change rather
 * than patched optimistically. Connect and disconnect lose no data and are reversible, so
 * they act immediately with no confirmation (§7); only removing the whole network is guarded.
 */
export function NetworkConnectionsDialog({
  network,
  onClose,
  onChanged
}: {
  network: NetworkSummary | undefined
  onClose: () => void
  onChanged: () => void
}): ReactNode {
  const { t } = useTranslation()
  const describeError = useDockerErrorMessage()
  const dialogRef = useRef<HTMLDialogElement>(null)

  const [containers, setContainers] = useState<readonly ContainerSummary[]>([])
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const open = network !== undefined

  const refresh = useCallback(async () => {
    const result = await window.docknox.containers.list()
    if (result.ok) setContainers(result.value)
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return

    if (open && !dialog.open) {
      dialog.showModal()
      setError(undefined)
      setSelected('')
      void refresh()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open, refresh])

  const run = async (
    kind: 'connect' | 'disconnect',
    networkId: string,
    containerId: string
  ): Promise<void> => {
    setBusy(true)
    setError(undefined)
    const call =
      kind === 'connect' ? window.docknox.networks.connect : window.docknox.networks.disconnect
    const result = await call({ networkId, containerId })
    setBusy(false)
    if (result.ok) {
      setSelected('')
      await refresh()
      onChanged()
    } else {
      setError(describeError(result.error))
    }
  }

  const attached =
    network === undefined
      ? []
      : containers.filter((container) => container.networks.includes(network.name))
  const connectable =
    network === undefined
      ? []
      : containers.filter((container) => !container.networks.includes(network.name))

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="network-connections-title"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="m-auto w-[min(32rem,92vw)] rounded-lg border border-border-subtle bg-surface-raised p-0 text-text-primary backdrop:bg-black/60"
    >
      {network !== undefined ? (
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-start gap-3">
            <Waypoints
              size={20}
              strokeWidth={ICON_STROKE}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-accent"
            />
            <div className="min-w-0 flex-1">
              <h2 id="network-connections-title" className="text-base font-medium">
                {t('networks.connections.title')}
              </h2>
              <p className="dk-mono mt-0.5 truncate text-[11px] text-text-muted">{network.name}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              title={t('common.close')}
              aria-label={t('common.close')}
              className="rounded p-1 text-text-muted transition-colors hover:bg-surface-overlay hover:text-text-primary disabled:opacity-30"
            >
              <X size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
            </button>
          </div>

          <section className="flex flex-col gap-1.5">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              {t('networks.connections.attached')}
            </h3>
            {attached.length === 0 ? (
              <p className="text-[11px] text-text-muted">
                {t('networks.connections.noneAttached')}
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {attached.map((container) => (
                  <li
                    key={container.id}
                    className="flex items-center justify-between gap-2 rounded bg-surface-base px-2 py-1"
                  >
                    <span className="dk-mono truncate text-[12px]">{container.name}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        void run('disconnect', network.id, container.id)
                      }}
                      title={t('networks.connections.disconnect', { name: container.name })}
                      aria-label={t('networks.connections.disconnect', { name: container.name })}
                      className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-text-muted transition-colors hover:bg-surface-overlay hover:text-status-error disabled:opacity-40"
                    >
                      <Unplug size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                      {t('networks.connections.disconnectShort')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-1.5">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              {t('networks.connections.connect')}
            </h3>
            {connectable.length === 0 ? (
              <p className="text-[11px] text-text-muted">{t('networks.connections.allAttached')}</p>
            ) : (
              <div className="flex items-center gap-2">
                <select
                  value={selected}
                  disabled={busy}
                  onChange={(event) => {
                    setSelected(event.target.value)
                  }}
                  aria-label={t('networks.connections.connect')}
                  className="dk-mono min-w-0 flex-1 rounded-md border border-border-subtle bg-surface-base px-2 py-1.5 text-[12px] text-text-primary focus:border-accent disabled:opacity-50"
                >
                  <option value="">{t('networks.connections.pick')}</option>
                  {connectable.map((container) => (
                    <option key={container.id} value={container.id}>
                      {container.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy || selected === ''}
                  onClick={() => {
                    void run('connect', network.id, selected)
                  }}
                  className="shrink-0 rounded-md bg-accent px-3 py-1.5 text-[12px] text-surface-base transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-30"
                >
                  {t('networks.connections.connectButton')}
                </button>
              </div>
            )}
          </section>

          {error !== undefined ? (
            <p role="alert" className="text-[11px] text-status-error">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </dialog>
  )
}
