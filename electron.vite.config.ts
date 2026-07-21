import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const shared = resolve('src/shared')

/**
 * Injects a strict CSP meta tag into the production bundle only (§8).
 *
 * The main process also sets a CSP response header, but packaged builds load the renderer
 * over file://, so the meta tag guarantees the policy applies regardless of how the
 * document was fetched. Dev is excluded because the Vite HMR client needs its websocket.
 */
function productionCspPlugin(): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; ')

  return {
    name: 'docknox:production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<head>',
        `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`
      )
    }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: { '@shared': shared }
    },
    build: {
      rollupOptions: {
        // The stream worker is forked as its own utilityProcess (§3), so it is built as a
        // second entry rather than being bundled into the main process.
        input: {
          index: resolve('src/main/index.ts'),
          'stream-worker': resolve('src/main/workers/stream-worker.ts')
        },
        output: { entryFileNames: '[name].js' }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: { '@shared': shared }
    },
    build: {
      rollupOptions: {
        // The splash window gets its own minimal bridge rather than the app's (§8).
        input: {
          index: resolve('src/preload/index.ts'),
          splash: resolve('src/preload/splash.ts')
        },
        output: { entryFileNames: '[name].js' }
      }
    }
  },
  renderer: {
    root: resolve('src/renderer'),
    plugins: [react(), tailwindcss(), productionCspPlugin()],
    resolve: {
      alias: {
        '@shared': shared,
        '@renderer': resolve('src/renderer/src')
      }
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          splash: resolve('src/renderer/splash.html')
        }
      }
    }
  }
})
