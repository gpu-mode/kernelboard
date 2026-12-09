import fs from 'fs'
import path from 'path'
import { defineConfig, type Plugin, type Rollup, type UserConfig } from 'vite'

type OutputChunk = Rollup.OutputChunk

// Lazily imported page modules that the boot script in index.html modulepreloads when they
// are the landing route, so their chunks download alongside the entry instead of after it runs.
// Home is in the entry chunk (it is most visitors' landing page and small), so nothing is
// listed yet. When a page becomes a lazy chunk (`import()` in app.ts), add it here only if a
// measurement shows the landing win: on the React branch the leaderboard closure (~105 kB gzip,
// mostly markdown) shared bandwidth with the entry and delayed the shell paint ~580 ms.
const LANDING_PAGES: Record<string, string> = {}

// Builds the boot script in index.html (`<script id="kb-boot">`) into an external file:
// - fills its `/*ROUTE_CHUNKS*/ {}` placeholder with
//   { [page]: [chunk URL, ...its static imports not already loaded by the entry] };
//   dynamic imports inside a page (e.g. the trend chart) stay off the landing path.
// - emits it as assets/boot-[hash].js, because the Flask CSP (script-src 'self') blocks inline
//   scripts. `defer` keeps it off the parse path while still running it before the entry
//   module (deferred and module scripts run in document order), so the app never starts its
//   own fetch first and leaves a prefetched response around for a later navigation to adopt.
function bootScript(): Plugin {
  const placeholder = '/*ROUTE_CHUNKS*/ {}'
  const inlineBoot = /<script id="kb-boot">([\s\S]*?)<\/script>/
  let base = '/'
  return {
    name: 'kernelboard-boot-script',
    apply: 'build',
    configResolved(config) {
      base = config.base
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const html = bundle['index.html']
        if (html?.type !== 'asset' || typeof html.source !== 'string') {
          throw new Error('boot-script: index.html missing from bundle')
        }
        const boot = inlineBoot.exec(html.source)?.[1]
        if (boot?.includes(placeholder) !== true) {
          throw new Error('boot-script: <script id="kb-boot"> with ROUTE_CHUNKS placeholder missing')
        }

        const chunks = new Map<string, OutputChunk>()
        for (const output of Object.values(bundle)) {
          if (output.type === 'chunk') chunks.set(output.fileName, output)
        }
        const staticClosure = (fileName: string, into: Set<string>) => {
          if (into.has(fileName)) return
          into.add(fileName)
          const chunk = chunks.get(fileName)
          if (chunk === undefined) throw new Error(`boot-script: unknown chunk ${fileName}`)
          for (const imported of chunk.imports) staticClosure(imported, into)
        }
        const entryFiles = new Set<string>()
        for (const chunk of chunks.values()) {
          if (chunk.isEntry) staticClosure(chunk.fileName, entryFiles)
        }
        const routeChunks: Record<string, string[]> = {}
        for (const [page, source] of Object.entries(LANDING_PAGES)) {
          // Rollup module ids are real paths (e.g. /tmp -> /private/tmp on macOS).
          const pageModule = fs.realpathSync(path.resolve(__dirname, source))
          // Not facadeModuleId: Rollup may merge a page into a chunk shared with other pages.
          let pageChunk: OutputChunk | undefined
          for (const chunk of chunks.values()) {
            if (chunk.moduleIds.includes(pageModule)) pageChunk = chunk
          }
          if (pageChunk === undefined || pageChunk.isEntry) {
            throw new Error(`boot-script: ${source} is not in a lazy chunk`)
          }
          const files = new Set<string>()
          staticClosure(pageChunk.fileName, files)
          routeChunks[page] = [...files].filter((f) => !entryFiles.has(f)).map((f) => base + f)
        }

        const ref = this.emitFile({
          type: 'asset',
          name: 'boot.js',
          source: boot.replace(placeholder, JSON.stringify(routeChunks)).trim() + '\n',
        })
        html.source = html.source.replace(inlineBoot, `<script defer src="${base}${this.getFileName(ref)}"></script>`)
      },
    },
  }
}

export default defineConfig({
  plugins: [bootScript()],
  base: '/',
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/tests/setup.ts',
  },
  server: {
    // macOS AirPlay squats on :5000; override with KERNELBOARD_API=http://127.0.0.1:5001
    proxy: {
      '/api': process.env['KERNELBOARD_API'] ?? 'http://127.0.0.1:5000',
      '/static': process.env['KERNELBOARD_API'] ?? 'http://127.0.0.1:5000',
    }
  },
  build: {
    // Flask's CSP is font-src 'self', which blocks data: URIs; Vite inlines KaTeX's small
    // fonts (<4 KiB) as data: by default, so they silently failed in production.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf)$/.test(file) ? false : undefined),
    outDir: path.resolve(__dirname, '../kernelboard/static/app'),
    emptyOutDir: true,
  },
} as UserConfig)
