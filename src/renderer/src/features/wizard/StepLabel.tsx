import type { ReactNode } from 'react'

/**
 * The numbered marker that turns the wizard's three panels into one sequence (§9).
 *
 * Its own file rather than a WizardModal export: the palette is a child of the modal, so
 * importing it back from there would close a cycle.
 */
export function StepLabel({
  step,
  label,
  hint
}: {
  step: number
  label: string
  hint?: string
}): ReactNode {
  return (
    <div className="flex items-center gap-2">
      <span
        aria-hidden="true"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent"
      >
        {step}
      </span>
      <h3 className="text-[12px] font-medium text-text-primary">{label}</h3>
      {hint === undefined ? null : (
        <span className="truncate text-[11px] text-text-muted">{hint}</span>
      )}
    </div>
  )
}
