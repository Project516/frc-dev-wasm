import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin, type ResolvedConfig } from 'vite'

// The workbench injects VS Code CSS itself, so it must be imported as a string.
const vscodeCssAsString: Plugin = {
  name: 'load-vscode-css-as-string',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    const resolved = await this.resolve(source, importer, options)
    if (resolved == null) {
      throw new Error(`Unable to resolve: ${source} from ${importer}`)
    }
    if (/node_modules\/(@codingame\/monaco-vscode|vscode|monaco-editor).*\.css$/.test(resolved.id)) {
      return { ...resolved, id: resolved.id + '?inline' }
    }
    return undefined
  }
}

// The nightly duplicates the stable site, so search engines should skip it
const noindexNightly: Plugin = {
  name: 'noindex-nightly',
  transformIndexHtml: () =>
    process.env.FRC_DEV_CHANNEL === 'nightly' ? [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex' } }] : []
}

// java-web (the JVM of WPILib 2027) reads folder listings only below the `listingRoot` a page passes (the site's base
// folder), and only where that folder has a java-web.list. The Java language server's Equinox finds its bundles by
// listing a folder. The file holds the names at the base, as `ls -p` prints them. A listing is in the build, the dev
// server answers for it at the base, and `vite preview` serves the build's.
const rootListing = (dirs: string[]): string =>
  `${[...new Set(dirs.flatMap((dir) => readdirSync(dir, { withFileTypes: true }).map((e) => (e.isDirectory() ? `${e.name}/` : e.name))))]
    .filter((name) => name !== 'java-web.list')
    .sort()
    .join('\n')}\n`
function javaWebListing(): Plugin {
  let config: ResolvedConfig
  return {
    name: 'java-web-listing',
    configResolved: (resolved) => void (config = resolved),
    configureServer: (server) => {
      // This hook runs before Vite strips the base from the URL
      const base = config.base.startsWith('/') ? config.base : '/'
      server.middlewares.use(`${base}java-web.list`, (_req, res) => {
        res.setHeader('content-type', 'text/plain')
        res.end(rootListing([config.root, config.publicDir]))
      })
    },
    closeBundle() {
      if (config.command === 'build') writeFileSync(join(config.root, config.build.outDir, 'java-web.list'), rootListing([join(config.root, config.build.outDir)]))
    }
  }
}

// Shown in Help: About and on the Get Started page
const version: string = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version
function commit(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(`${version}${process.env.FRC_DEV_CHANNEL ? `-${process.env.FRC_DEV_CHANNEL}` : ''} (${commit()})`),
    __APP_DATE__: JSON.stringify(new Date().toISOString())
  },
  base: process.env.BASE_PATH ?? './',
  // A missing file must be a 404, not index.html: java-web (the 2027 JVM) and the Java language server look files up
  appType: 'mpa',
  build: {
    target: 'esnext',
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url))
      }
    }
  },
  worker: {
    format: 'es'
  },
  plugins: [vscodeCssAsString, noindexNightly, javaWebListing()],
  optimizeDeps: {
    include: [
      '@codingame/monaco-vscode-api',
      '@codingame/monaco-vscode-api/extensions',
      '@codingame/monaco-vscode-api/monaco',
      'vscode/localExtensionHost'
    ]
  },
  resolve: {
    dedupe: ['vscode'],
    // just-bash's browser build imports node:zlib for gzip
    alias: { 'node:zlib': fileURLToPath(new URL('src/frc/terminal/zlibShim.ts', import.meta.url)) }
  }
})
