import { IPC_CHANNELS } from '@shared/ipc-contract'
import type { SettingsStore } from '../services/settings'
import { registerHandler } from './register'

/** Preferences IPC. No engine involved, so no connection handle and no guard. */
export function registerSettingsHandlers(settings: SettingsStore): void {
  registerHandler(IPC_CHANNELS.SETTINGS_GET, () => settings.get())
  registerHandler(IPC_CHANNELS.SETTINGS_UPDATE, (patch) => settings.update(patch))
}
