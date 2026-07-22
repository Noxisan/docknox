import { Network as NetworkIcon, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { DockerError } from '@shared/types/docker-error'
import { NETWORK_NAME_PATTERN } from '@shared/types/network'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'

/**
 * Creating a network (§1, §9).
 *
 * A bridge network is the common case, so the dialog asks for a name and one meaningful
 * option — whether the network is internal (no outbound route, its containers reach each
 * other and nothing else). The name is validated against the daemon's own grammar before
 * the call. Creating a network destroys nothing, so there is no confirmation to clear (§7).
 */
export function CreateNetworkDialog({
  open,
  onClose,
  onCreated
}: {
  open: boolean
  onClose: () => void
  onCreated: () => void
}): ReactNode {
  const { t } = useTranslation()
  const describeError = useDockerErrorMessage()

  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const [name, setName] = useState('')
  const [internal, setInternal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<DockerError | undefined>(undefined)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return

    if (open && !dialog.open) {
      dialog.showModal()
      inputRef.current?.focus()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  const valid = NETWORK_NAME_PATTERN.test(name)

  const close = (): void => {
    if (busy) return
    setName('')
    setInternal(false)
    setError(undefined)
    onClose()
  }

  const submit = (event: React.FormEvent): void => {
    event.preventDefault()
    if (!valid || busy) return

    setBusy(true)
    setError(undefined)
    void (async () => {
      const result = await window.docknox.networks.create({ name, internal })
      setBusy(false)
      if (result.ok) {
        setName('')
        setInternal(false)
        onCreated()
        onClose()
      } else {
        setError(result.error)
      }
    })()
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="create-network-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      className="m-auto w-[min(30rem,92vw)] rounded-lg border border-border-subtle bg-surface-raised p-0 text-text-primary backdrop:bg-black/60"
    >
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <div className="flex items-start gap-3">
          <NetworkIcon
            size={20}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-accent"
          />
          <div className="min-w-0 flex-1">
            <h2 id="create-network-title" className="text-base font-medium">
              {t('networks.create.title')}
            </h2>
            <p className="mt-0.5 text-[11px] text-text-muted">{t('networks.create.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={busy}
            title={t('common.cancel')}
            aria-label={t('common.cancel')}
            className="rounded p-1 text-text-muted transition-colors hover:bg-surface-overlay hover:text-text-primary disabled:opacity-30"
          >
            <X size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </button>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
            {t('networks.create.name')}
          </span>
          <input
            ref={inputRef}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
            }}
            disabled={busy}
            placeholder="app-net"
            aria-label={t('networks.create.name')}
            aria-invalid={name.length > 0 && !valid}
            className="dk-mono rounded-md border border-border-subtle bg-surface-base px-2.5 py-1.5 text-[13px] text-text-primary placeholder:text-text-muted focus:border-accent disabled:opacity-50"
          />
          <span
            className={`text-[11px] ${name.length > 0 && !valid ? 'text-status-error' : 'text-text-muted'}`}
          >
            {t('networks.create.nameHint')}
          </span>
        </label>

        <label className="flex items-start gap-2.5">
          <input
            type="checkbox"
            checked={internal}
            disabled={busy}
            onChange={(event) => {
              setInternal(event.target.checked)
            }}
            className="mt-0.5 accent-accent"
          />
          <span className="flex flex-col">
            <span className="text-[13px] text-text-primary">{t('networks.create.internal')}</span>
            <span className="text-[11px] text-text-muted">
              {t('networks.create.internalHint')}
            </span>
          </span>
        </label>

        {error !== undefined ? (
          <p role="alert" className="flex items-start gap-2 text-status-error">
            <TriangleAlert
              size={14}
              strokeWidth={ICON_STROKE}
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            {describeError(error)}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={close}
            disabled={busy}
            className="rounded-md border border-border-subtle px-3 py-1.5 text-text-muted transition-colors hover:border-accent hover:text-text-primary disabled:opacity-30"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={busy || !valid}
            className="rounded-md bg-accent px-3 py-1.5 text-surface-base transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-30"
          >
            {busy ? t('networks.create.creating') : t('networks.create.submit')}
          </button>
        </div>
      </form>
    </dialog>
  )
}
