import { CircleCheck, Download, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { DockerError } from '@shared/types/docker-error'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'

/**
 * Pulling an image (§9).
 *
 * The bar tracks the engine's own layer progress rather than a spinner, because a large
 * image takes minutes and "something is happening" is not the same as "it is nearly done".
 * A pull is not cancellable once started — the engine has no such call — so the dialog
 * says so by staying put rather than offering a button that would lie.
 */
export function PullDialog({
  open,
  onClose,
  onPulled
}: {
  open: boolean
  onClose: () => void
  onPulled: () => void
}): ReactNode {
  const { t } = useTranslation()
  const describeError = useDockerErrorMessage()

  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const [reference, setReference] = useState('')
  const [pulling, setPulling] = useState(false)
  const [ratio, setRatio] = useState(0)
  const [error, setError] = useState<DockerError | undefined>(undefined)
  const [done, setDone] = useState(false)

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

  // Progress arrives on its own channel for as long as this dialog is mounted; the
  // subscription is released on unmount so a closed dialog never keeps a listener alive.
  useEffect(() => {
    if (!open) return undefined
    return window.docknox.images.onPullProgress((progress) => {
      setRatio(progress.ratio)
    })
  }, [open])

  const reset = (): void => {
    setReference('')
    setRatio(0)
    setError(undefined)
    setDone(false)
  }

  const close = (): void => {
    if (pulling) return
    reset()
    onClose()
  }

  const submit = (event: React.FormEvent): void => {
    event.preventDefault()
    const target = reference.trim()
    if (target.length === 0 || pulling) return

    setPulling(true)
    setError(undefined)
    setDone(false)
    setRatio(0)

    void (async () => {
      const result = await window.docknox.images.pull(target)
      setPulling(false)

      if (result.ok) {
        setDone(true)
        setRatio(1)
        onPulled()
      } else {
        setError(result.error)
      }
    })()
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="pull-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      className="m-auto w-[min(30rem,92vw)] rounded-lg border border-border-subtle bg-surface-raised p-0 text-text-primary backdrop:bg-black/60"
    >
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <div className="flex items-start gap-3">
          <Download
            size={20}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-accent"
          />
          <div className="min-w-0 flex-1">
            <h2 id="pull-title" className="text-base font-medium">
              {t('images.pull.title')}
            </h2>
            <p className="mt-0.5 text-[11px] text-text-muted">{t('images.pull.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={pulling}
            title={t('images.pull.close')}
            aria-label={t('images.pull.close')}
            className="rounded p-1 text-text-muted transition-colors hover:bg-surface-overlay hover:text-text-primary disabled:opacity-30"
          >
            <X size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </button>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
            {t('images.pull.reference')}
          </span>
          <input
            ref={inputRef}
            value={reference}
            onChange={(e) => {
              setReference(e.target.value)
            }}
            disabled={pulling}
            placeholder="nginx:1.27"
            aria-label={t('images.pull.reference')}
            className="dk-mono rounded-md border border-border-subtle bg-surface-base px-2.5 py-1.5 text-[13px] text-text-primary placeholder:text-text-muted focus:border-accent disabled:opacity-50"
          />
          {/* States the default rather than applying it silently. */}
          <span className="text-[11px] text-text-muted">{t('images.pull.tagHint')}</span>
        </label>

        {pulling || done ? (
          <div className="flex flex-col gap-1.5">
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(ratio * 100)}
              aria-label={t('images.pull.progressLabel')}
              className="h-1 overflow-hidden rounded-full bg-surface-overlay"
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-200 ease-out"
                style={{ width: `${(ratio * 100).toFixed(1)}%` }}
              />
            </div>
            <span className="text-[11px] text-text-muted">
              {done
                ? t('images.pull.done')
                : t('images.pull.progress', { percent: Math.round(ratio * 100) })}
            </span>
          </div>
        ) : null}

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
          {done ? (
            <>
              <CircleCheck
                size={14}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
                className="text-status-running"
              />
              <button
                type="button"
                onClick={close}
                className="rounded-md bg-accent px-3 py-1.5 text-surface-base transition-colors hover:bg-accent-strong"
              >
                {t('images.pull.finish')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={close}
                disabled={pulling}
                className="rounded-md border border-border-subtle px-3 py-1.5 text-text-muted transition-colors hover:border-accent hover:text-text-primary disabled:opacity-30"
              >
                {t('danger.cancel')}
              </button>
              <button
                type="submit"
                disabled={pulling || reference.trim().length === 0}
                className="rounded-md bg-accent px-3 py-1.5 text-surface-base transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-30"
              >
                {pulling ? t('images.pull.pulling') : t('images.pull.start')}
              </button>
            </>
          )}
        </div>
      </form>
    </dialog>
  )
}
