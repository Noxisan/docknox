import { PlugZap, ServerOff } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from './components/EmptyState'
import { Sidebar } from './components/Sidebar'
import { TitleBar } from './components/TitleBar'
import type { ResourceKind } from './components/resource-icons'
import { ContextPicker } from './features/connection/ContextPicker'
import { ComposePage } from './features/compose/ComposePage'
import { ContainersPage } from './features/containers/ContainersPage'
import { ConfirmDialog } from './features/danger/ConfirmDialog'
import { ImagesPage } from './features/images/ImagesPage'
import { WizardModal } from './features/wizard/WizardModal'
import { SystemPage } from './features/system/SystemPage'
import { NetworksPage } from './features/networks/NetworksPage'
import { VolumesPage } from './features/volumes/VolumesPage'
import { useConnectionStore } from './store/connection'
import { useContainerPanelStore } from './store/container-panel'
import { useSettingsStore } from './store/settings'

const PAGES: Partial<Record<ResourceKind, () => ReactNode>> = {
  containers: ContainersPage,
  images: ImagesPage,
  volumes: VolumesPage,
  networks: NetworksPage,
  compose: ComposePage,
  system: SystemPage
}

export function App(): ReactNode {
  const { t } = useTranslation()
  const [active, setActive] = useState<ResourceKind>('containers')
  const initialise = useConnectionStore((s) => s.initialise)
  const status = useConnectionStore((s) => s.state.status)
  const contexts = useConnectionStore((s) => s.contexts)
  const ready = useConnectionStore((s) => s.ready)
  const panelTarget = useContainerPanelStore((s) => s.target)
  const loadSettings = useSettingsStore((s) => s.load)

  // Preferences are read once at boot; the theme is applied to the document as they land.
  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  // The panel lives in the container list, so opening it from anywhere else — the compose
  // page, for instance — brings the view along rather than opening nothing.
  useEffect(() => {
    if (panelTarget !== undefined) setActive('containers')
  }, [panelTarget])

  useEffect(() => {
    // The subscription is torn down on unmount so no listener outlives the window (§6).
    let unsubscribe: (() => void) | undefined
    void initialise().then((fn) => {
      unsubscribe = fn
    })
    return () => {
      unsubscribe?.()
    }
  }, [initialise])

  const Page = PAGES[active] ?? SystemPage
  const connected = status === 'connected'

  return (
    <div className="flex h-full flex-col">
      <TitleBar />

      <div className="flex min-h-0 flex-1">
        <Sidebar active={active} onSelect={setActive} />
        <main className="flex-1 overflow-hidden">
          {connected ? (
            <Page />
          ) : !ready ? null : contexts.length === 0 ? (
            <EmptyState
              icon={ServerOff}
              title={t('connection.noSocketTitle')}
              body={t('connection.noSocketBody')}
            />
          ) : (
            <EmptyState
              icon={PlugZap}
              title={t('connection.notConnectedTitle')}
              body={t('connection.notConnectedBody')}
            >
              <ContextPicker />
            </EmptyState>
          )}
        </main>
      </div>

      {/* Mounted once at the root: a destructive confirmation is global, not per-page (§7). */}
      <ConfirmDialog />
      <WizardModal />
    </div>
  )
}
