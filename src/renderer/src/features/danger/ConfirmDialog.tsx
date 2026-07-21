import { TriangleAlert } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ICON_STROKE } from '@renderer/components/resource-icons'
import { useDangerStore } from '@renderer/store/danger'

/**
 * The confirmation surface for destructive operations (§7).
 *
 * It states the consequence, then enumerates every affected target by name — batch and
 * prune operations must show what they will delete, not just how many. Targets that lose
 * data are marked individually, so "3 containers" and "3 containers *with their data*" can
 * never look the same.
 *
 * A native <dialog> is used so focus trapping, Escape-to-dismiss and inertness of the page
 * behind come from the platform rather than being re-implemented badly.
 */
export function ConfirmDialog(): ReactNode {
  const { t } = useTranslation()
  const plan = useDangerStore((s) => s.plan)
  const busy = useDangerStore((s) => s.busy)
  const confirm = useDangerStore((s) => s.confirm)
  const cancel = useDangerStore((s) => s.cancel)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return

    if (plan !== undefined && !dialog.open) {
      dialog.showModal()
    } else if (plan === undefined && dialog.open) {
      dialog.close()
    }
  }, [plan])

  if (plan === undefined) return null

  return (
    <dialog
      ref={dialogRef}
      // Escape must route through the store so the token is released, not just hidden.
      onCancel={(event) => {
        event.preventDefault()
        void cancel()
      }}
      aria-labelledby="danger-title"
      className="m-auto max-w-lg rounded-lg border border-border-subtle bg-surface-raised p-0 text-text-primary backdrop:bg-black/60"
    >
      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-start gap-3">
          <TriangleAlert
            size={20}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
            className={plan.destroysData ? 'text-status-error' : 'text-status-paused'}
          />
          <div>
            <h2 id="danger-title" className="text-base font-medium">
              {t(`danger.title.${plan.kind}`)}
            </h2>
            <p className="mt-1 text-text-muted">{t(plan.summaryKey, plan.summaryParams)}</p>
          </div>
        </div>

        {plan.destroysData ? (
          <p className="rounded-md border border-status-error bg-surface-overlay px-3 py-2 text-status-error">
            {t('danger.dataWarning')}
          </p>
        ) : null}

        <div>
          <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
            {t('danger.affected', { count: plan.targets.length })}
          </h3>
          <ul className="max-h-56 overflow-y-auto rounded-md border border-border-subtle divide-y divide-border-subtle">
            {plan.targets.map((target) => (
              <li key={target.id} className="flex items-baseline justify-between gap-3 px-3 py-1.5">
                <span className="dk-mono truncate text-[12px]">{target.label}</span>
                <span className="flex items-center gap-2 shrink-0">
                  {target.detail !== undefined ? (
                    <span className="dk-mono truncate text-[11px] text-text-muted">
                      {target.detail}
                    </span>
                  ) : null}
                  {target.destroysData ? (
                    <span className="text-[11px] text-status-error">{t('danger.losesData')}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex justify-end gap-2">
          {/* Cancel is first and autofocused: the safe choice is the default one. */}
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={() => void cancel()}
            className="rounded-md border border-border-subtle px-3 py-1.5 transition-colors hover:bg-surface-overlay disabled:opacity-50"
          >
            {t('danger.cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void confirm()}
            className="rounded-md bg-status-error px-3 py-1.5 font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {busy ? t('danger.working') : t('danger.confirm')}
          </button>
        </div>
      </div>
    </dialog>
  )
}
