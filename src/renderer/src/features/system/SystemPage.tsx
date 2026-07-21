import { RefreshCw, Trash2, TriangleAlert } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { DiskUsageEntry } from '@shared/types/system'
import { Field, FieldGroup } from '@renderer/components/Field'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { formatBytes, formatCount, shortId } from '@renderer/lib/format'
import { LanguageControl } from '@renderer/features/settings/LanguageControl'
import { ThemeControl } from '@renderer/features/settings/ThemeControl'
import { useDangerStore } from '@renderer/store/danger'
import { useConnectionStore } from '@renderer/store/connection'
import { useSystemStore } from '@renderer/store/system'

function DiskRow({
  label,
  entry,
  locale
}: {
  label: string
  entry: DiskUsageEntry
  locale: string
}): ReactNode {
  const { t } = useTranslation()
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="text-[11px] uppercase tracking-wide text-text-muted">{label}</dt>
      <dd className="dk-mono text-end text-[12px]">
        {/* The row label already names the resource, so the count needs no noun after it. */}
        <span className="text-text-muted">{formatCount(entry.count, locale)}</span>
        <span className="text-text-primary">
          {' · '}
          {formatBytes(entry.sizeBytes, locale)}
        </span>
        {entry.reclaimableBytes > 0 ? (
          <span className="text-text-muted">
            {' · '}
            {t('system.reclaimable', { size: formatBytes(entry.reclaimableBytes, locale) })}
          </span>
        ) : null}
      </dd>
    </div>
  )
}

export function SystemPage(): ReactNode {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const connectionStatus = useConnectionStore((s) => s.state.status)
  const { info, version, diskUsage, error, loading, load, reset } = useSystemStore()
  const describeError = useDockerErrorMessage()
  const present = useDangerStore((s) => s.present)

  const requestPrune = (): void => {
    void (async () => {
      const result = await window.docknox.system.requestPrune()
      if (result.ok) present(result.value)
    })()
  }

  useEffect(() => {
    if (connectionStatus === 'connected') {
      void load()
    } else {
      // Never keep showing figures from an engine we are no longer talking to (§6).
      reset()
    }
  }, [connectionStatus, load, reset])

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-border-subtle px-6 py-4">
        <div>
          <h1 className="text-base font-medium text-text-primary">{t('system.title')}</h1>
          <p className="text-text-muted">{t('system.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading || connectionStatus !== 'connected'}
          aria-label={t('system.refresh')}
          title={t('system.refresh')}
          className="rounded-md border border-border-subtle p-2 text-text-muted transition-colors hover:border-accent hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RefreshCw
            size={ICON_SIZE.inline}
            strokeWidth={ICON_STROKE}
            className={loading ? 'animate-spin' : ''}
            aria-hidden="true"
          />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-6">
        {error !== undefined ? (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-md border border-status-error bg-surface-raised p-3"
          >
            <TriangleAlert
              size={ICON_SIZE.inline}
              strokeWidth={ICON_STROKE}
              className="mt-0.5 shrink-0 text-status-error"
              aria-hidden="true"
            />
            <div>
              <p className="text-text-primary">{describeError(error)}</p>
              {error.detail !== undefined ? (
                <p className="dk-mono mt-1 text-[11px] text-text-muted">{error.detail}</p>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2">
          {version !== undefined ? (
            <FieldGroup title={t('system.engine')}>
              <Field label={t('system.serverVersion')} mono>
                {version.version}
              </Field>
              <Field label={t('system.apiVersion')} mono>
                {version.apiVersion}
              </Field>
              <Field label={t('system.minApiVersion')} mono>
                {version.minApiVersion}
              </Field>
              <Field label={t('system.goVersion')} mono>
                {version.goVersion}
              </Field>
              <Field label={t('system.gitCommit')} mono>
                {shortId(version.gitCommit)}
              </Field>
            </FieldGroup>
          ) : null}

          {info !== undefined ? (
            <>
              <FieldGroup title={t('system.host')}>
                <Field label={t('system.operatingSystem')}>{info.operatingSystem}</Field>
                <Field label={t('system.kernelVersion')} mono>
                  {info.kernelVersion}
                </Field>
                <Field label={t('system.architecture')} mono>
                  {info.architecture}
                </Field>
                <Field label={t('system.cpus')} mono>
                  {formatCount(info.cpus, locale)}
                </Field>
                <Field label={t('system.memory')} mono>
                  {formatBytes(info.memoryBytes, locale)}
                </Field>
              </FieldGroup>

              <FieldGroup title={t('system.storage')}>
                <Field label={t('system.storageDriver')} mono>
                  {info.storageDriver}
                </Field>
                <Field label={t('system.cgroupVersion')} mono>
                  {info.cgroupVersion}
                </Field>
                <Field label={t('system.rootDir')} mono>
                  {info.dockerRootDir}
                </Field>
                <Field label={t('system.rootless')}>
                  <span className={info.rootless ? 'text-status-running' : 'text-text-muted'}>
                    {info.rootless ? t('system.rootlessOn') : t('system.rootlessOff')}
                  </span>
                </Field>
                <Field label={t('system.containers')} mono>
                  {`${formatCount(info.containers.running, locale)} ${t('system.running')} · ${formatCount(
                    info.containers.paused,
                    locale
                  )} ${t('system.paused')} · ${formatCount(info.containers.stopped, locale)} ${t(
                    'system.stopped'
                  )}`}
                </Field>
              </FieldGroup>
            </>
          ) : null}

          {diskUsage !== undefined ? (
            <section className="rounded-md border border-border-subtle bg-surface-raised p-4">
              <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                {t('system.diskUsage')}
              </h2>
              <dl className="divide-y divide-border-subtle">
                <DiskRow label={t('system.images')} entry={diskUsage.images} locale={locale} />
                <DiskRow
                  label={t('system.containers')}
                  entry={diskUsage.containers}
                  locale={locale}
                />
                <DiskRow label={t('system.volumes')} entry={diskUsage.volumes} locale={locale} />
                <DiskRow
                  label={t('system.buildCache')}
                  entry={diskUsage.buildCache}
                  locale={locale}
                />
              </dl>
            </section>
          ) : null}
        </div>

        {info !== undefined && info.warnings.length > 0 ? (
          <section className="mt-4 rounded-md border border-status-paused bg-surface-raised p-4">
            <h2 className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-status-paused">
              <TriangleAlert size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
              {t('system.warnings')}
            </h2>
            <ul className="dk-mono flex flex-col gap-1 text-[12px] text-text-muted">
              {info.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* The disk usage above reports what could be reclaimed; this is where it can be.
            Volumes are deliberately absent from the sweep and stay on their own page (§7). */}
        <section className="mt-4 rounded-md border border-border-subtle bg-surface-raised p-4">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
            {t('system.reclaim.title')}
          </h2>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-text-primary">{t('system.reclaim.label')}</p>
              <p className="text-[11px] text-text-muted">{t('system.reclaim.hint')}</p>
            </div>
            <button
              type="button"
              onClick={requestPrune}
              className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle px-2.5 py-1.5 text-status-error/80 transition-colors hover:border-status-error hover:text-status-error"
            >
              <Trash2 size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
              {t('system.reclaim.action')}
            </button>
          </div>
        </section>

        {/* Preferences live here until they earn a page of their own. They are about the
            app rather than the engine, so they sit apart from the daemon's own facts. */}
        <section className="mt-4 rounded-md border border-border-subtle bg-surface-raised p-4">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
            {t('settings.title')}
          </h2>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-text-primary">{t('settings.theme.label')}</p>
                <p className="text-[11px] text-text-muted">{t('settings.theme.hint')}</p>
              </div>
              <ThemeControl />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3">
              <div>
                <p className="text-text-primary">{t('settings.language.label')}</p>
                <p className="text-[11px] text-text-muted">{t('settings.language.hint')}</p>
              </div>
              <LanguageControl />
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
