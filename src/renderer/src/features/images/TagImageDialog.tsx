import { Tag, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { DockerError } from '@shared/types/docker-error'
import type { ImageSummary } from '@shared/types/image'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { primaryName } from './sort'

/** The transport's reference grammar, mirrored for gating the submit; the service parses fully. */
const REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._\-/:@]*$/

/**
 * Tagging an image (§1, §9).
 *
 * A tag is a second name for the same image, not a copy, so this is non-destructive and needs
 * no confirmation (§7). The target is fixed by id — the dialog names the image it is tagging —
 * and the new reference is validated against the transport grammar before the call.
 */
export function TagImageDialog({
  image,
  onClose,
  onTagged
}: {
  image: ImageSummary | undefined
  onClose: () => void
  onTagged: () => void
}): ReactNode {
  const { t } = useTranslation()
  const describeError = useDockerErrorMessage()

  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<DockerError | undefined>(undefined)

  const open = image !== undefined

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return

    if (open && !dialog.open) {
      dialog.showModal()
      setReference('')
      setError(undefined)
      inputRef.current?.focus()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  const trimmed = reference.trim()
  const valid = REFERENCE_PATTERN.test(trimmed)

  const close = (): void => {
    if (busy) return
    onClose()
  }

  const submit = (event: React.FormEvent): void => {
    event.preventDefault()
    if (image === undefined || !valid || busy) return

    setBusy(true)
    setError(undefined)
    void (async () => {
      const result = await window.docknox.images.tag({ imageId: image.id, reference: trimmed })
      setBusy(false)
      if (result.ok) {
        onTagged()
        onClose()
      } else {
        setError(result.error)
      }
    })()
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="tag-image-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      className="m-auto w-[min(30rem,92vw)] rounded-lg border border-border-subtle bg-surface-raised p-0 text-text-primary backdrop:bg-black/60"
    >
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <div className="flex items-start gap-3">
          <Tag
            size={20}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-accent"
          />
          <div className="min-w-0 flex-1">
            <h2 id="tag-image-title" className="text-base font-medium">
              {t('images.tag.title')}
            </h2>
            <p className="mt-0.5 text-[11px] text-text-muted">
              {image === undefined
                ? null
                : t('images.tag.subtitle', { name: primaryName(image) })}
            </p>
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
            {t('images.tag.reference')}
          </span>
          <input
            ref={inputRef}
            value={reference}
            onChange={(event) => {
              setReference(event.target.value)
            }}
            disabled={busy}
            placeholder="myapp:1.0"
            aria-label={t('images.tag.reference')}
            aria-invalid={trimmed.length > 0 && !valid}
            className="dk-mono rounded-md border border-border-subtle bg-surface-base px-2.5 py-1.5 text-[13px] text-text-primary placeholder:text-text-muted focus:border-accent disabled:opacity-50"
          />
          <span
            className={`text-[11px] ${trimmed.length > 0 && !valid ? 'text-status-error' : 'text-text-muted'}`}
          >
            {t('images.tag.referenceHint')}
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
            {busy ? t('images.tag.tagging') : t('images.tag.submit')}
          </button>
        </div>
      </form>
    </dialog>
  )
}
