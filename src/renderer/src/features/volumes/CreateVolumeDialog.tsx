import { HardDrive, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { DockerError } from '@shared/types/docker-error'
import { VOLUME_NAME_PATTERN } from '@shared/types/volume'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'

/**
 * Creating a volume (§1, §9).
 *
 * A named `local` volume is the common case, so the dialog asks for the one thing it needs —
 * a name — and validates it against the daemon's own grammar before the call, so an invalid
 * name is caught here rather than bounced back as an engine error. Creating a volume adds
 * storage rather than destroying it, so there is no confirmation to clear (§7).
 */
export function CreateVolumeDialog({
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

  const valid = VOLUME_NAME_PATTERN.test(name)

  const close = (): void => {
    if (busy) return
    setName('')
    setError(undefined)
    onClose()
  }

  const submit = (event: React.FormEvent): void => {
    event.preventDefault()
    if (!valid || busy) return

    setBusy(true)
    setError(undefined)
    void (async () => {
      const result = await window.docknox.volumes.create({ name })
      setBusy(false)
      if (result.ok) {
        setName('')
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
      aria-labelledby="create-volume-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      className="m-auto w-[min(30rem,92vw)] rounded-lg border border-border-subtle bg-surface-raised p-0 text-text-primary backdrop:bg-black/60"
    >
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <div className="flex items-start gap-3">
          <HardDrive
            size={20}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-accent"
          />
          <div className="min-w-0 flex-1">
            <h2 id="create-volume-title" className="text-base font-medium">
              {t('volumes.create.title')}
            </h2>
            <p className="mt-0.5 text-[11px] text-text-muted">{t('volumes.create.subtitle')}</p>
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
            {t('volumes.create.name')}
          </span>
          <input
            ref={inputRef}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
            }}
            disabled={busy}
            placeholder="app-data"
            aria-label={t('volumes.create.name')}
            aria-invalid={name.length > 0 && !valid}
            className="dk-mono rounded-md border border-border-subtle bg-surface-base px-2.5 py-1.5 text-[13px] text-text-primary placeholder:text-text-muted focus:border-accent disabled:opacity-50"
          />
          <span
            className={`text-[11px] ${name.length > 0 && !valid ? 'text-status-error' : 'text-text-muted'}`}
          >
            {t('volumes.create.nameHint')}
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
            {busy ? t('volumes.create.creating') : t('volumes.create.submit')}
          </button>
        </div>
      </form>
    </dialog>
  )
}
