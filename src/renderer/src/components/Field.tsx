import type { ReactNode } from 'react'

interface FieldProps {
  readonly label: string
  readonly children: ReactNode
  /** Machine output and identifiers render mono and stay LTR (§9). */
  readonly mono?: boolean
}

export function Field({ label, children, mono = false }: FieldProps): ReactNode {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="text-[11px] uppercase tracking-wide text-text-muted shrink-0">{label}</dt>
      <dd className={`text-end text-text-primary ${mono ? 'dk-mono text-[12px]' : ''}`}>
        {children}
      </dd>
    </div>
  )
}

interface FieldGroupProps {
  readonly title: string
  readonly children: ReactNode
}

export function FieldGroup({ title, children }: FieldGroupProps): ReactNode {
  return (
    <section className="rounded-md border border-border-subtle bg-surface-raised p-4">
      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
        {title}
      </h2>
      <dl className="divide-y divide-border-subtle">{children}</dl>
    </section>
  )
}
