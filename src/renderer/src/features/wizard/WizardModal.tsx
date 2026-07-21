import { Boxes, CircleCheck, Loader, PackagePlus, TriangleAlert, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { TEMPLATES } from '@shared/catalogue/templates'
import { containerName, networkName } from '@shared/stack-naming'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useWizardStore } from '@renderer/store/wizard'
import { findProblems, requiredEnvKeys, type BlueprintProblem } from './blueprint'
import { CataloguePalette, DRAG_TYPE, decodeDrag } from './CataloguePalette'
import { ServiceCard } from './ServiceCard'

/**
 * The container wizard (§7, §9).
 *
 * Three regions: blocks on the left, the stack being assembled in the middle, ready-made
 * templates along the bottom. Blocks are dragged onto the canvas or added with a button,
 * because a drag-only interface is unusable from a keyboard.
 *
 * Nothing reaches the engine until Build is pressed, and the footer states exactly what
 * will be created — containers, network and volumes, by name — so pressing it holds no
 * surprises (§7).
 */

function problemText(problem: BlueprintProblem, t: TFunction): string {
  switch (problem.kind) {
    case 'missing-env':
      return t('wizard.problems.missingEnv', { key: problem.key })
    case 'unresolved-reference':
      return t('wizard.problems.unresolvedReference', { key: problem.key })
    case 'missing-dependency':
      return t('wizard.problems.missingDependency', { dependency: problem.dependency })
    case 'duplicate-host-port':
      return t('wizard.problems.duplicateHostPort', { port: problem.hostPort })
    case 'invalid-name':
      return t('wizard.problems.invalidName')
    case 'no-services':
      return t('wizard.problems.noServices')
  }
}

export function WizardModal(): ReactNode {
  const { t } = useTranslation()
  const describeError = useDockerErrorMessage()

  const open = useWizardStore((s) => s.open)
  const project = useWizardStore((s) => s.project)
  const services = useWizardStore((s) => s.services)
  const building = useWizardStore((s) => s.building)
  const progress = useWizardStore((s) => s.progress)
  const result = useWizardStore((s) => s.result)
  const error = useWizardStore((s) => s.error)
  const store = useWizardStore.getState()

  const dialogRef = useRef<HTMLDialogElement>(null)
  const [dragOver, setDragOver] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return

    if (open && !dialog.open) dialog.showModal()
    else if (!open && dialog.open) dialog.close()
  }, [open])

  const required = useMemo(() => requiredEnvKeys(), [])
  const problems = useMemo(
    () => findProblems(project, services, required),
    [project, services, required]
  )

  const problemsByService = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const problem of problems) {
      if (!('serviceId' in problem)) continue
      const list = map.get(problem.serviceId) ?? []
      list.push(problemText(problem, t))
      map.set(problem.serviceId, list)
    }
    return map
  }, [problems, t])

  const globalProblems = problems.filter((problem) => !('serviceId' in problem))
  const usedIds = useMemo(() => new Set(services.map((service) => service.id)), [services])
  const canBuild = problems.length === 0 && !building

  if (!open) return null

  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setDragOver(false)

    const payload = decodeDrag(event.dataTransfer.getData(DRAG_TYPE))
    if (payload === undefined) return

    if (payload.source === 'catalogue') store.addCatalogueService(payload.id)
    else store.addHubImage(payload.id)
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="wizard-title"
      onCancel={(event) => {
        event.preventDefault()
        store.closeWizard()
      }}
      className="m-auto h-[86vh] max-h-[86vh] w-[min(1120px,94vw)] max-w-[94vw] rounded-xl border border-border-subtle bg-surface-raised p-0 text-text-primary backdrop:bg-black/60"
    >
      <div className="flex h-full flex-col">
        {/* ------------------------------------------------------------- header */}
        <header className="flex items-center gap-3 border-b border-border-subtle px-4 py-3">
          <PackagePlus
            size={20}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
            className="text-status-running"
          />
          <div className="min-w-0 flex-1">
            <h2 id="wizard-title" className="text-base font-medium">
              {t('wizard.title')}
            </h2>
            <p className="text-[11px] text-text-muted">{t('wizard.subtitle')}</p>
          </div>

          <label className="flex items-center gap-2">
            <span className="text-[11px] text-text-muted">{t('wizard.stackName')}</span>
            <input
              value={project}
              onChange={(e) => {
                store.setProject(e.target.value)
              }}
              aria-label={t('wizard.stackName')}
              className="dk-mono w-52 rounded-md border border-border-subtle bg-surface-base px-2 py-1 text-[12px] focus:border-accent"
            />
          </label>

          <button
            type="button"
            onClick={store.closeWizard}
            disabled={building}
            title={t('wizard.close')}
            aria-label={t('wizard.close')}
            className="rounded p-1.5 text-text-muted transition-colors hover:bg-surface-overlay hover:text-text-primary disabled:opacity-30"
          >
            <X size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </button>
        </header>

        <div className="flex min-h-0 flex-1">
          <CataloguePalette
            usedIds={usedIds}
            onAddCatalogue={store.addCatalogueService}
            onAddHub={store.addHubImage}
          />

          {/* ----------------------------------------------------------- canvas */}
          <div
            onDragOver={(event) => {
              event.preventDefault()
              event.dataTransfer.dropEffect = 'copy'
              setDragOver(true)
            }}
            onDragLeave={() => {
              setDragOver(false)
            }}
            onDrop={onDrop}
            className={`flex min-h-0 flex-1 flex-col transition-colors ${
              dragOver ? 'bg-accent/5' : ''
            }`}
          >
            <div className="flex-1 overflow-y-auto p-3">
              {services.length === 0 ? (
                <div
                  className={`flex h-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center ${
                    dragOver ? 'border-accent' : 'border-border-subtle'
                  }`}
                >
                  <Boxes
                    size={28}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                    className="text-text-muted"
                  />
                  <p className="text-text-primary">{t('wizard.emptyTitle')}</p>
                  <p className="max-w-sm text-[11px] text-text-muted">{t('wizard.emptyBody')}</p>
                </div>
              ) : (
                <ul className="flex flex-col gap-2">
                  {services.map((service) => (
                    <ServiceCard
                      key={service.id}
                      service={service}
                      project={project}
                      problems={problemsByService.get(service.id) ?? []}
                      onChange={(patch) => {
                        store.updateService(service.id, patch)
                      }}
                      onRemove={() => {
                        store.removeService(service.id)
                      }}
                    />
                  ))}
                </ul>
              )}
            </div>

            {/* -------------------------------------------------------- templates */}
            <div className="border-t border-border-subtle px-3 py-2">
              <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                {t('wizard.templatesTitle')}
              </h3>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {TEMPLATES.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => {
                      store.applyTemplate(template)
                    }}
                    title={t(template.descriptionKey)}
                    className="shrink-0 rounded-md border border-border-subtle bg-surface-base px-2.5 py-1.5 text-start transition-colors hover:border-accent"
                  >
                    <span className="block text-[12px] text-text-primary">{template.name}</span>
                    <span className="block text-[10px] text-text-muted">
                      {t('wizard.serviceCount', { count: template.serviceIds.length })}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* ------------------------------------------------------------- footer */}
        <footer className="border-t border-border-subtle px-4 py-3">
          {result !== undefined ? (
            <div className="flex items-center gap-2">
              <CircleCheck
                size={ICON_SIZE.inline}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
                className="shrink-0 text-status-running"
              />
              <p className="flex-1 text-text-primary">
                {t('wizard.built', { count: result.started.length, project: result.project })}
              </p>
              <button
                type="button"
                onClick={() => {
                  store.dismissResult()
                  store.closeWizard()
                }}
                className="rounded-md bg-accent px-3 py-1.5 text-surface-base transition-colors hover:bg-accent-strong"
              >
                {t('wizard.done')}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                {error !== undefined ? (
                  <p role="alert" className="flex items-start gap-1.5 text-status-error">
                    <TriangleAlert
                      size={14}
                      strokeWidth={ICON_STROKE}
                      aria-hidden="true"
                      className="mt-0.5 shrink-0"
                    />
                    {describeError(error)}
                  </p>
                ) : building ? (
                  <p className="flex items-center gap-2 text-text-muted">
                    <Loader
                      size={14}
                      strokeWidth={ICON_STROKE}
                      aria-hidden="true"
                      className="animate-spin"
                    />
                    {progress === undefined
                      ? t('wizard.starting')
                      : t(`wizard.phases.${progress.phase}`, {
                          service: progress.serviceId ?? '',
                          percent:
                            progress.ratio === undefined ? 0 : Math.round(progress.ratio * 100)
                        })}
                  </p>
                ) : globalProblems.length > 0 ? (
                  <p className="text-[11px] text-status-paused">
                    {problemText(globalProblems[0] as BlueprintProblem, t)}
                  </p>
                ) : (
                  // States the whole consequence before it happens: names, not counts (§7).
                  <p className="truncate text-[11px] text-text-muted">
                    {t('wizard.willCreate', {
                      count: services.length,
                      network: networkName(project),
                      first: services[0] === undefined ? '' : containerName(project, services[0].id)
                    })}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={store.clearStack}
                disabled={building || services.length === 0}
                className="rounded-md border border-border-subtle px-3 py-1.5 text-text-muted transition-colors hover:border-accent hover:text-text-primary disabled:opacity-30"
              >
                {t('wizard.clear')}
              </button>

              <button
                type="button"
                onClick={() => void store.build()}
                disabled={!canBuild}
                className="rounded-md bg-status-running px-4 py-1.5 font-medium text-surface-base transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
              >
                {t('wizard.build')}
              </button>
            </div>
          )}
        </footer>
      </div>
    </dialog>
  )
}
