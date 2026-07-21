import {
  Boxes,
  CircleCheck,
  HardDrive,
  Layers,
  Loader,
  MousePointerClick,
  Network,
  PackagePlus,
  TriangleAlert,
  X
} from 'lucide-react'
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
import { StepLabel } from './StepLabel'
import { ServiceCard } from './ServiceCard'

/**
 * The container wizard (§7, §9).
 *
 * Read left to right, it is three numbered steps: pick blocks, name and assemble the stack,
 * then review what will be created and build it. The numbering is the point — the previous
 * layout put the same three regions on screen with nothing to say which came first, so the
 * stack name sat in the title bar like a stray widget and the templates — the fastest way in
 * — were a scrolling strip along the bottom edge.
 *
 * Templates now live in the empty canvas, where they read as the invitation they are, and
 * only there: applying one replaces the stack, so offering it beside work in progress would
 * be offering to discard it.
 *
 * Nothing reaches the engine until Build is pressed, and step 3 states exactly what will be
 * created — containers, network and volumes, by name — so pressing it holds no surprises (§7).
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

/** One figure of the build plan, so the review reads as facts rather than a sentence. */
function PlanChip({
  icon: Icon,
  text,
  title
}: {
  icon: typeof Boxes
  text: string
  title?: string
}): ReactNode {
  return (
    <span
      title={title}
      className="flex items-center gap-1.5 rounded-md bg-surface-overlay px-2 py-1 text-[11px] text-text-muted"
    >
      <Icon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" className="text-text-muted" />
      {text}
    </span>
  )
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
  const nameRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return

    if (open && !dialog.open) {
      dialog.showModal()
      // showModal focuses the first tabbable element, which is Close — so opening the
      // wizard and pressing Enter would shut it again. Step 2's name field is where the
      // work starts, so that is where focus belongs.
      nameRef.current?.focus()
    } else if (!open && dialog.open) dialog.close()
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

  // A volume's name carries its service id, so two services never share one and a plain
  // sum is the true count.
  const volumeCount = useMemo(
    () => services.reduce((total, service) => total + service.volumes.length, 0),
    [services]
  )

  if (!open) return null

  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setDragOver(false)

    const payload = decodeDrag(event.dataTransfer.getData(DRAG_TYPE))
    if (payload === undefined) return

    if (payload.source === 'catalogue') store.addCatalogueService(payload.id)
    else store.addHubImage(payload.id)
  }

  const firstService = services[0]
  const nameExample =
    firstService === undefined
      ? containerName(project, 'web')
      : containerName(project, firstService.id)

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="wizard-title"
      onCancel={(event) => {
        event.preventDefault()
        store.closeWizard()
      }}
      className="m-auto h-[86vh] max-h-[86vh] w-[min(1180px,94vw)] max-w-[94vw] rounded-xl border border-border-subtle bg-surface-raised p-0 text-text-primary backdrop:bg-black/60"
    >
      <div className="flex h-full flex-col">
        {/* ------------------------------------------------------------- header */}
        <header className="flex items-center gap-3 border-b border-border-subtle px-5 py-3.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-status-running/12 text-status-running">
            <PackagePlus size={18} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="wizard-title" className="text-[15px] font-medium leading-tight">
              {t('wizard.title')}
            </h2>
            <p className="text-[11px] text-text-muted">{t('wizard.subtitle')}</p>
          </div>

          <button
            type="button"
            onClick={store.closeWizard}
            disabled={building}
            title={t('wizard.close')}
            aria-label={t('wizard.close')}
            className="rounded-lg p-2 text-text-muted transition-colors hover:bg-surface-overlay hover:text-text-primary disabled:opacity-30"
          >
            <X size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </button>
        </header>

        <div className="flex min-h-0 flex-1">
          {/* ------------------------------------------------------- step 1 */}
          <CataloguePalette
            usedIds={usedIds}
            onAddCatalogue={store.addCatalogueService}
            onAddHub={store.addHubImage}
          />

          {/* --------------------------------------------- step 2 · the canvas */}
          <section
            onDragOver={(event) => {
              event.preventDefault()
              event.dataTransfer.dropEffect = 'copy'
              setDragOver(true)
            }}
            onDragLeave={() => {
              setDragOver(false)
            }}
            onDrop={onDrop}
            className={`flex min-h-0 flex-1 flex-col transition-colors ${dragOver ? 'bg-accent/5' : ''}`}
          >
            {/* The stack name belongs to the thing being assembled, so it sits at the head of
                the canvas — and says what it will name, because every container, the network
                and every volume inherit it. */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border-subtle px-4 py-3">
              <StepLabel step={2} label={t('wizard.steps.assemble')} />

              <label className="ms-auto flex items-center gap-2">
                <span className="text-[11px] text-text-muted">{t('wizard.stackName')}</span>
                <input
                  ref={nameRef}
                  value={project}
                  onChange={(e) => {
                    store.setProject(e.target.value)
                  }}
                  aria-label={t('wizard.stackName')}
                  aria-describedby="wizard-name-hint"
                  className="dk-mono w-56 rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-[12px] focus:border-accent"
                />
              </label>
              <span id="wizard-name-hint" className="dk-mono text-[10px] text-text-muted">
                {t('wizard.nameHint', { example: nameExample })}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {services.length === 0 ? (
                <div className="flex flex-col gap-5">
                  <div
                    className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
                      dragOver ? 'border-accent bg-accent/5' : 'border-border-subtle'
                    }`}
                  >
                    <MousePointerClick
                      size={26}
                      strokeWidth={ICON_STROKE}
                      aria-hidden="true"
                      className="text-text-muted"
                    />
                    <p className="text-[13px] text-text-primary">{t('wizard.emptyTitle')}</p>
                    <p className="max-w-sm text-[11px] leading-relaxed text-text-muted">
                      {t('wizard.emptyBody')}
                    </p>
                  </div>

                  {/* Templates are the fastest way to a working stack, so they are visible
                      here rather than in a strip along the bottom edge. */}
                  <div>
                    <div className="mb-2 flex items-center gap-2">
                      <Layers
                        size={14}
                        strokeWidth={ICON_STROKE}
                        aria-hidden="true"
                        className="text-text-muted"
                      />
                      <h3 className="text-[12px] font-medium text-text-primary">
                        {t('wizard.templatesTitle')}
                      </h3>
                      <span className="text-[11px] text-text-muted">
                        {t('wizard.templatesLead')}
                      </span>
                    </div>

                    <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2">
                      {TEMPLATES.map((template) => (
                        <li key={template.id}>
                          <button
                            type="button"
                            onClick={() => {
                              store.applyTemplate(template)
                            }}
                            className="group flex h-full w-full items-start gap-2.5 rounded-lg border border-border-subtle bg-surface-base p-3 text-start transition-colors hover:border-accent hover:bg-surface-overlay"
                          >
                            <Boxes
                              size={16}
                              strokeWidth={ICON_STROKE}
                              aria-hidden="true"
                              className="mt-0.5 shrink-0 text-text-muted transition-colors group-hover:text-accent"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-baseline gap-2">
                                <span className="truncate text-[13px] text-text-primary">
                                  {template.name}
                                </span>
                                <span className="shrink-0 text-[10px] text-text-muted">
                                  {t('wizard.serviceCount', { count: template.serviceIds.length })}
                                </span>
                              </span>
                              <span className="mt-0.5 block text-[11px] leading-snug text-text-muted">
                                {t(template.descriptionKey)}
                              </span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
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
          </section>
        </div>

        {/* --------------------------------------------------- step 3 · review */}
        <footer className="border-t border-border-subtle px-5 py-3">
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
                className="rounded-lg bg-accent px-3.5 py-2 text-surface-base transition-colors hover:bg-accent-strong"
              >
                {t('wizard.done')}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <StepLabel step={3} label={t('wizard.steps.build')} />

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
                  <p className="flex items-center gap-1.5 text-[11px] text-status-paused">
                    <TriangleAlert
                      size={12}
                      strokeWidth={ICON_STROKE}
                      aria-hidden="true"
                      className="shrink-0"
                    />
                    {problemText(globalProblems[0] as BlueprintProblem, t)}
                  </p>
                ) : (
                  // States the whole consequence before it happens: names, not counts (§7).
                  <div className="flex flex-wrap items-center gap-1.5">
                    <PlanChip
                      icon={Boxes}
                      text={t('wizard.plan.containers', { count: services.length })}
                      title={services
                        .map((service) => containerName(project, service.id))
                        .join('\n')}
                    />
                    <PlanChip icon={Network} text={networkName(project)} />
                    {volumeCount > 0 ? (
                      <PlanChip
                        icon={HardDrive}
                        text={t('wizard.plan.volumes', { count: volumeCount })}
                      />
                    ) : null}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={store.clearStack}
                disabled={building || services.length === 0}
                className="rounded-lg border border-border-subtle px-3.5 py-2 text-text-muted transition-colors hover:border-accent hover:text-text-primary disabled:opacity-30"
              >
                {t('wizard.clear')}
              </button>

              <button
                type="button"
                onClick={() => void store.build()}
                disabled={!canBuild}
                className="flex items-center gap-2 rounded-lg bg-status-running px-4 py-2 font-medium text-surface-base transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <PackagePlus size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                {t('wizard.build')}
              </button>
            </div>
          )}
        </footer>
      </div>
    </dialog>
  )
}
