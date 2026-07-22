import { History, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { DockerError } from '@shared/types/docker-error'
import type { ImageHistoryLayer, ImageSummary } from '@shared/types/image'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { formatBytes, formatRelativeTime } from '@renderer/lib/format'
import { primaryName } from './sort'

/**
 * An image's build history (§1) — read-only, so it opens straight into a list with no actions.
 *
 * Layers come newest-first from the engine. The command is shown as the line that produced the
 * layer (the service has already stripped the shell wrapper), and a metadata-only layer — one
 * that added no filesystem bytes — is dimmed so the layers that actually cost space stand out.
 */
export function ImageHistoryDialog({
  image,
  onClose
}: {
  image: ImageSummary | undefined
  onClose: () => void
}): ReactNode {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const describeError = useDockerErrorMessage()
  const dialogRef = useRef<HTMLDialogElement>(null)

  const [layers, setLayers] = useState<readonly ImageHistoryLayer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<DockerError | undefined>(undefined)

  const open = image !== undefined
  const imageId = image?.id

  const load = useCallback(async (id: string) => {
    setLoading(true)
    setError(undefined)
    const result = await window.docknox.images.history({ imageId: id })
    setLoading(false)
    if (result.ok) setLayers(result.value)
    else setError(result.error)
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return

    if (open && !dialog.open) {
      dialog.showModal()
      if (imageId !== undefined) void load(imageId)
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open, imageId, load])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="image-history-title"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="m-auto flex max-h-[80vh] w-[min(44rem,92vw)] flex-col rounded-lg border border-border-subtle bg-surface-raised p-0 text-text-primary backdrop:bg-black/60"
    >
      {image !== undefined ? (
        <>
          <div className="flex items-start gap-3 border-b border-border-subtle p-5">
            <History
              size={20}
              strokeWidth={ICON_STROKE}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-accent"
            />
            <div className="min-w-0 flex-1">
              <h2 id="image-history-title" className="text-base font-medium">
                {t('images.history.title')}
              </h2>
              <p className="dk-mono mt-0.5 truncate text-[11px] text-text-muted">
                {primaryName(image)}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              title={t('common.close')}
              aria-label={t('common.close')}
              className="rounded p-1 text-text-muted transition-colors hover:bg-surface-overlay hover:text-text-primary"
            >
              <X size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {loading ? (
              <p className="p-3 text-[12px] text-text-muted">{t('images.history.loading')}</p>
            ) : error !== undefined ? (
              <p role="alert" className="p-3 text-[12px] text-status-error">
                {describeError(error)}
              </p>
            ) : layers.length === 0 ? (
              <p className="p-3 text-[12px] text-text-muted">{t('images.history.empty')}</p>
            ) : (
              <ol className="flex flex-col">
                {layers.map((layer, index) => {
                  const empty = layer.sizeBytes === 0
                  return (
                    <li
                      // History layers have no stable id (many are `<missing>`), and their
                      // order is the identity here, so the index is the key.
                      key={index}
                      className="flex items-start gap-3 border-b border-border-subtle px-3 py-2 last:border-b-0"
                    >
                      <span
                        className={`dk-mono w-20 shrink-0 text-end text-[11px] tabular-nums ${
                          empty ? 'text-text-muted' : 'text-text-primary'
                        }`}
                      >
                        {empty ? '—' : formatBytes(layer.sizeBytes, locale)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p
                          className={`dk-mono whitespace-pre-wrap break-words text-[12px] ${
                            empty ? 'text-text-muted' : 'text-text-primary'
                          }`}
                        >
                          {layer.createdBy.length === 0 ? '—' : layer.createdBy}
                        </p>
                        {layer.createdAtMs > 0 ? (
                          <p className="mt-0.5 text-[11px] text-text-muted">
                            {formatRelativeTime(layer.createdAtMs, locale)}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
        </>
      ) : null}
    </dialog>
  )
}
