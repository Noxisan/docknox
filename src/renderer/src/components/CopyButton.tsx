import { Check, Copy } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useCopy } from '@renderer/hooks/useCopy'
import { ICON_STROKE } from './resource-icons'

/**
 * Copies a machine value (an id, digest, mountpoint) to the clipboard. Sits inline beside the
 * value it copies; §9 keeps it quiet — muted until hovered — since it repeats down a panel and
 * must not compete with the text it serves. On success it briefly shows a check.
 *
 * `label` names what is being copied for assistive tech ("Copy container ID"); the value
 * itself is never announced, since it may be a secret-looking string (§8).
 */
export function CopyButton({ value, label }: { value: string; label?: string }): ReactNode {
  const { t } = useTranslation()
  const { copied, copy } = useCopy()
  const title = copied ? t('common.copied') : (label ?? t('common.copy'))

  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={() => {
        void copy(value)
      }}
      className={`inline-flex shrink-0 items-center rounded p-0.5 transition-colors ${
        copied ? 'text-accent' : 'text-text-muted hover:text-text-primary'
      }`}
    >
      {copied ? (
        <Check size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
      ) : (
        <Copy size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
      )}
    </button>
  )
}
