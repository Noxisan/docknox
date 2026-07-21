import { STARTUP_STEPS, type StartupProgress } from '@shared/types/startup'
import { applyDocumentLanguage, detectLanguage, resources } from '@renderer/i18n/config'
import logoUrl from '@renderer/assets/logo.png'
import './splash.css'

/**
 * The splash window (§9).
 *
 * Deliberately not React, and deliberately not i18next: this window exists to be on screen
 * in the first frame, and pulling a framework plus a translation runtime in to draw three
 * elements would delay the one thing it is for. Strings still come from the shared locale
 * files (§10) — only the lookup is direct.
 *
 * The bar is driven by real main-process steps, never by a timer. A progress bar that
 * animates independently of what is happening is a decoration that lies.
 */

const language = detectLanguage()
applyDocumentLanguage(language)

const strings = resources[language].splash
const root = document.getElementById('splash')

function stepLabel(step: StartupProgress['step']): string {
  return strings.steps[step]
}

function render(container: HTMLElement): void {
  const logo = document.createElement('img')
  logo.src = logoUrl
  // The wordmark is drawn into the artwork, so the image carries the app name and `alt` is
  // its accessible equivalent rather than decoration.
  logo.alt = 'docknox'
  logo.className = 'splash-logo'
  logo.draggable = false

  const track = document.createElement('div')
  track.className = 'splash-track'
  track.setAttribute('role', 'progressbar')
  track.setAttribute('aria-valuemin', '0')
  track.setAttribute('aria-valuemax', String(STARTUP_STEPS.length))
  track.setAttribute('aria-valuenow', '0')
  track.setAttribute('aria-label', strings.starting)

  const fill = document.createElement('div')
  fill.className = 'splash-fill'
  track.appendChild(fill)

  const label = document.createElement('p')
  label.className = 'splash-label'
  // Announced politely: the wait is informational, and interrupting a screen reader for
  // each of six steps would be noise.
  label.setAttribute('aria-live', 'polite')
  label.textContent = strings.starting

  container.append(logo, track, label)

  window.docknoxSplash.onProgress((progress: StartupProgress) => {
    const ratio = Math.min(1, progress.completed / progress.total)
    fill.style.inlineSize = `${(ratio * 100).toFixed(1)}%`

    track.setAttribute('aria-valuenow', String(progress.completed))
    track.setAttribute('aria-valuetext', stepLabel(progress.step))

    label.textContent = stepLabel(progress.step)
    // A step that could not complete — no engine running, for instance — is stated rather
    // than hidden. The app still starts, and the user should know what it found.
    label.classList.toggle('splash-label--failed', progress.failed === true)
  })
}

if (root !== null) render(root)
