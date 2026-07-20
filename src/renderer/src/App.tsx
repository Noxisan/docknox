import { PlugZap, ServerOff } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from './components/EmptyState'
import { Sidebar } from './components/Sidebar'
import type { ResourceKind } from './components/resource-icons'
import { ContextPicker } from './features/connection/ContextPicker'
import { SystemPage } from './features/system/SystemPage'
import { useConnectionStore } from './store/connection'

export function App(): ReactNode {
  const { t } = useTranslation()
  const [active, setActive] = useState<ResourceKind>('system')
  const initialise = useConnectionStore((s) => s.initialise)
  const status = useConnectionStore((s) => s.state.status)
  const contexts = useConnectionStore((s) => s.contexts)
  const ready = useConnectionStore((s) => s.ready)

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

  const connected = status === 'connected'

  return (
    <div className="flex h-full">
      <Sidebar active={active} onSelect={setActive} />
      <main className="flex-1 overflow-hidden">
        {connected ? (
          <SystemPage />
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
  )
}
