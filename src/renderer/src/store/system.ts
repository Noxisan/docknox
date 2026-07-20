import { create } from 'zustand'
import type { DockerError } from '@shared/types/docker-error'
import type { DiskUsage, EngineVersion, SystemInfo } from '@shared/types/system'

interface SystemStore {
  readonly info: SystemInfo | undefined
  readonly version: EngineVersion | undefined
  readonly diskUsage: DiskUsage | undefined
  readonly error: DockerError | undefined
  readonly loading: boolean
  load: () => Promise<void>
  reset: () => void
}

export const useSystemStore = create<SystemStore>((set) => ({
  info: undefined,
  version: undefined,
  diskUsage: undefined,
  error: undefined,
  loading: false,

  load: async () => {
    set({ loading: true, error: undefined })
    const [info, version, diskUsage] = await Promise.all([
      window.docknox.system.info(),
      window.docknox.system.version(),
      window.docknox.system.diskUsage()
    ])

    // Any one failing is reported; partial results are still shown rather than blanking
    // the page, so a df failure does not hide otherwise-good engine info.
    const firstError = [info, version, diskUsage].find((r) => !r.ok)
    set({
      info: info.ok ? info.value : undefined,
      version: version.ok ? version.value : undefined,
      diskUsage: diskUsage.ok ? diskUsage.value : undefined,
      error: firstError !== undefined && !firstError.ok ? firstError.error : undefined,
      loading: false
    })
  },

  reset: () => {
    set({
      info: undefined,
      version: undefined,
      diskUsage: undefined,
      error: undefined,
      loading: false
    })
  }
}))
