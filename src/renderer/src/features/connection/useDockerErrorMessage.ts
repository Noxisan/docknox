import { useTranslation } from 'react-i18next'
import type { DockerError } from '@shared/types/docker-error'

/**
 * Resolves a typed engine error into display text (§10).
 *
 * The main process sends an i18n key rather than a sentence, so the same error reads
 * correctly in every locale and no user-facing string is hardcoded in a service.
 */
export function useDockerErrorMessage(): (error: DockerError) => string {
  const { t } = useTranslation()
  return (error: DockerError) => t(error.messageKey, { defaultValue: t('errors.docker.unknown') })
}
