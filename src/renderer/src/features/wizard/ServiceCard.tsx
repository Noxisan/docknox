import { ChevronDown, ChevronRight, Eye, EyeOff, RefreshCw, Trash2, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { containerName } from '@shared/stack-naming'
import { RESTART_POLICIES, type StackService } from '@shared/types/stack'
import { ICON_STROKE } from '@renderer/components/resource-icons'
import { generateSecret } from './blueprint'

/**
 * One service on the canvas, with its configuration (§9).
 *
 * Collapsed it states the essentials — image, tag, published ports. Expanded it exposes
 * exactly the four things that decide whether a container is useful: ports, environment,
 * volumes and restart policy. Secrets are masked until asked for (§8).
 */

function Field({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
        {label}
      </span>
      {children}
    </label>
  )
}

const inputClass =
  'dk-mono w-full rounded border border-border-subtle bg-surface-base px-2 py-1 text-[12px] text-text-primary focus:border-accent'

export function ServiceCard({
  service,
  project,
  problems,
  onChange,
  onRemove
}: {
  service: StackService
  project: string
  problems: readonly string[]
  onChange: (patch: Partial<StackService>) => void
  onRemove: () => void
}): ReactNode {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set())

  const published = service.ports.filter((port) => port.hostPort !== undefined)
  const hasProblem = problems.length > 0

  const toggleReveal = (key: string): void => {
    const next = new Set(revealed)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setRevealed(next)
  }

  return (
    <li
      className={`rounded-lg border bg-surface-raised ${
        hasProblem ? 'border-status-error/60' : 'border-border-subtle'
      }`}
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => {
            setExpanded((value) => !value)
          }}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 text-start"
        >
          {expanded ? (
            <ChevronDown
              size={14}
              strokeWidth={ICON_STROKE}
              aria-hidden="true"
              className="text-text-muted"
            />
          ) : (
            <ChevronRight
              size={14}
              strokeWidth={ICON_STROKE}
              aria-hidden="true"
              className="text-text-muted"
            />
          )}

          <span className="flex min-w-0 flex-col">
            <span className="dk-mono truncate text-[13px] text-text-primary">
              {containerName(project, service.id)}
            </span>
            <span className="dk-mono truncate text-[11px] text-text-muted">
              {service.image}:{service.tag}
              {published.length > 0
                ? ` · ${published.map((port) => `${String(port.hostPort)}→${port.containerPort}`).join(', ')}`
                : ''}
            </span>
          </span>
        </button>

        {service.source === 'hub' ? (
          <span className="shrink-0 rounded bg-surface-overlay px-1.5 py-px text-[10px] text-text-muted">
            {t('wizard.fromHub')}
          </span>
        ) : null}

        <button
          type="button"
          onClick={onRemove}
          title={t('wizard.removeService')}
          aria-label={`${t('wizard.removeService')}: ${service.id}`}
          className="shrink-0 rounded p-1 text-text-muted transition-colors hover:bg-status-error/15 hover:text-status-error"
        >
          <X size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </button>
      </div>

      {hasProblem ? (
        <ul className="border-t border-border-subtle px-3 py-1.5">
          {problems.map((problem) => (
            <li key={problem} className="text-[11px] text-status-error">
              {problem}
            </li>
          ))}
        </ul>
      ) : null}

      {expanded ? (
        <div className="flex flex-col gap-3 border-t border-border-subtle p-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('wizard.fields.image')}>
              <input
                className={inputClass}
                value={service.image}
                onChange={(e) => {
                  onChange({ image: e.target.value })
                }}
              />
            </Field>
            <Field label={t('wizard.fields.tag')}>
              <input
                className={inputClass}
                value={service.tag}
                onChange={(e) => {
                  onChange({ tag: e.target.value })
                }}
              />
            </Field>
          </div>

          <Field label={t('wizard.fields.restart')}>
            <select
              className={inputClass}
              value={service.restart}
              onChange={(e) => {
                onChange({ restart: e.target.value as StackService['restart'] })
              }}
            >
              {RESTART_POLICIES.map((policy) => (
                <option key={policy} value={policy}>
                  {t(`wizard.restart.${policy}`)}
                </option>
              ))}
            </select>
          </Field>

          {/* ------------------------------------------------------------- ports */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              {t('wizard.fields.ports')}
            </span>
            {service.ports.length === 0 ? (
              <p className="text-[11px] text-text-muted">{t('wizard.noPorts')}</p>
            ) : (
              service.ports.map((port, index) => (
                <div
                  key={`${port.containerPort}-${port.protocol}`}
                  className="flex items-center gap-2"
                >
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={port.hostPort ?? ''}
                    placeholder={t('wizard.unpublished')}
                    aria-label={t('wizard.hostPortFor', { port: port.containerPort })}
                    className={inputClass}
                    onChange={(e) => {
                      const raw = e.target.value.trim()
                      const parsed = Number.parseInt(raw, 10)
                      const ports = service.ports.map((entry, position) =>
                        position === index
                          ? {
                              containerPort: entry.containerPort,
                              protocol: entry.protocol,
                              // An empty field means "do not publish", which is a real
                              // choice: the service stays reachable inside the stack.
                              ...(raw.length > 0 && Number.isFinite(parsed)
                                ? { hostPort: parsed }
                                : {})
                            }
                          : entry
                      )
                      onChange({ ports })
                    }}
                  />
                  <span aria-hidden="true" className="text-text-muted">
                    →
                  </span>
                  <span className="dk-mono w-24 shrink-0 text-[12px] text-text-muted">
                    {port.containerPort}/{port.protocol}
                  </span>
                </div>
              ))
            )}
          </div>

          {/* --------------------------------------------------------------- env */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              {t('wizard.fields.env')}
            </span>
            {service.env.length === 0 ? (
              <p className="text-[11px] text-text-muted">{t('wizard.noEnv')}</p>
            ) : (
              service.env.map((entry, index) => {
                const isSecret = entry.secret === true
                const show = revealed.has(entry.key)

                return (
                  <div key={entry.key} className="flex items-center gap-2">
                    <span
                      className="dk-mono w-44 shrink-0 truncate text-[11px] text-text-muted"
                      title={entry.key}
                    >
                      {entry.key}
                    </span>
                    <input
                      // Secret values stay masked until explicitly revealed (§8).
                      type={isSecret && !show ? 'password' : 'text'}
                      value={entry.value}
                      aria-label={entry.key}
                      className={inputClass}
                      onChange={(e) => {
                        const env = service.env.map((item, position) =>
                          position === index ? { ...item, value: e.target.value } : item
                        )
                        onChange({ env })
                      }}
                    />
                    {isSecret ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            toggleReveal(entry.key)
                          }}
                          title={show ? t('wizard.hideValue') : t('wizard.revealValue')}
                          aria-label={show ? t('wizard.hideValue') : t('wizard.revealValue')}
                          className="shrink-0 rounded p-1 text-text-muted hover:text-text-primary"
                        >
                          {show ? (
                            <EyeOff size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                          ) : (
                            <Eye size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const env = service.env.map((item, position) =>
                              position === index ? { ...item, value: generateSecret() } : item
                            )
                            onChange({ env })
                          }}
                          title={t('wizard.regenerate')}
                          aria-label={`${t('wizard.regenerate')}: ${entry.key}`}
                          className="shrink-0 rounded p-1 text-text-muted hover:text-accent"
                        >
                          <RefreshCw size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                        </button>
                      </>
                    ) : null}
                  </div>
                )
              })
            )}
          </div>

          {/* ----------------------------------------------------------- volumes */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              {t('wizard.fields.volumes')}
            </span>
            {service.volumes.length === 0 ? (
              <p className="text-[11px] text-text-muted">{t('wizard.noVolumes')}</p>
            ) : (
              service.volumes.map((volume, index) => (
                <div key={volume.containerPath} className="flex items-center gap-2">
                  <span className="dk-mono w-44 shrink-0 truncate text-[11px] text-text-muted">
                    {volume.name}
                  </span>
                  <input
                    className={inputClass}
                    value={volume.containerPath}
                    aria-label={t('wizard.mountPathFor', { name: volume.name })}
                    onChange={(e) => {
                      const volumes = service.volumes.map((item, position) =>
                        position === index ? { ...item, containerPath: e.target.value } : item
                      )
                      onChange({ volumes })
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onChange({
                        volumes: service.volumes.filter((_, position) => position !== index)
                      })
                    }}
                    title={t('wizard.removeVolume')}
                    aria-label={`${t('wizard.removeVolume')}: ${volume.name}`}
                    className="shrink-0 rounded p-1 text-text-muted hover:text-status-error"
                  >
                    <Trash2 size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </li>
  )
}
