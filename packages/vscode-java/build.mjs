// Builds Red Hat's Language Support for Java (with the Eclipse JDT language server) and Project Manager for Java
// for the browser into apps/ide/public/runtime/vscode-java/<name>/: their sources at the release tag with
// patches/<name>/ applied, bundled with Node's modules replaced by shims/, plus the resources of the released
// vsix (the language server, schemas, snippets, webview pages). The language server's classes that patches/jdtls/
// changes are recompiled with the JDK of a java-web season, so fetch-deps runs first. Skips unless a season of
// WPILIB_YEARS runs on java-web, since the language server needs Java 21 and CheerpJ is Java 17; `--force` builds anyway.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { unzipSync, zipSync } from 'fflate'
import { rolldown } from 'rolldown'
import { JAVA_WEB_YEARS, WPILIB_YEARS } from '../runtime/src/years.ts'

// The release of each extension: its repository and the commit of its tag, and the vsix to take resources from
// with its sha256. `keep` picks the vsix files that the browser needs.
const EXTENSIONS = {
  java: {
    version: '1.57.0',
    repo: 'https://github.com/redhat-developer/vscode-java.git',
    commit: '4e49f187a903b8c7b1ed7277a3b2535691fd59f3',
    vsix: 'https://github.com/redhat-developer/vscode-java/releases/download/v1.57.0/vscode-java-1.57.0-1110.vsix',
    vsixSha256: '80a6b852577aec37510b1f975e188279181e8c30ab5cae88812d941cd2d11bff',
    // The language server for Linux, the webview pages (their bundles are built from React), the schema and the
    // documents the commands show, and Lombok's agent. Not the Node bundle or the other platforms' configuration.
    keep: [
      /^package\.nls\.json$/,
      /^LICENSE\.txt$/,
      /^icons\//,
      /^schemas\//,
      /^snippets\//,
      /^formatters\//,
      /^document\//,
      /^language-support\//,
      /^webview-resources\//,
      /^dist\/(dashboard|changeSignature)\.(js|css)$/,
      /^server\/plugins\//,
      /^server\/config_linux\//,
      /^lombok\//
    ],
    // Settings of the browser: the language server runs in java-web's JDK over stdio, the classpath comes from the
    // IDE and not from Gradle or Maven, which need processes
    settings: {
      'java.jdt.ls.java.home': '/jdk',
      'java.server.launchMode': 'Standard',
      'java.import.gradle.enabled': false,
      'java.import.maven.enabled': false,
      'java.configuration.updateBuildConfiguration': 'disabled',
      'java.jdt.ls.androidSupport.enabled': 'off',
      'java.sharedIndexes.enabled': 'off',
      'java.project.importHint': false,
      'java.eclipse.downloadSources': false,
      'java.maven.downloadSources': false
    }
  },
  'java-dependency': {
    version: '0.27.7',
    repo: 'https://github.com/microsoft/vscode-java-dependency.git',
    commit: '5a62e6664de42701234dda83043400caa6797a05',
    vsix: 'https://open-vsx.org/api/vscjava/vscode-java-dependency/0.27.7/file/vscjava.vscode-java-dependency-0.27.7.vsix',
    vsixSha256: 'da7c82e61e69f66dfe0ad66a3bb517772944ee065122b672ccf7de40dd3bb469',
    keep: [/^package\.nls\.json$/, /^LICENSE\.txt$/, /^logo\.png$/, /^icons\//, /^images\//, /^resources\//, /^templates\//, /^javaConfig\.json$/, /^server\//],
    settings: {}
  },
  'java-debug': {
    version: '0.60.0',
    repo: 'https://github.com/microsoft/vscode-java-debug.git',
    commit: 'de956124522131d135488abd59e7c6305b544ce8',
    vsix: 'https://open-vsx.org/api/vscjava/vscode-java-debug/0.60.0/file/vscjava.vscode-java-debug-0.60.0.vsix',
    vsixSha256: 'f09ebe358a7b08b3c17b21b8d8207b0649acad120eb6f1604dc4f15379f59d66',
    // The debug adapter is a bundle of the language server. Not the no-config scripts, which start programs.
    keep: [/^package\.nls\.json$/, /^LICENSE\.txt$/, /^logo\.png$/, /^server\//],
    settings: {}
  }
}

const HERE = import.meta.dirname
const ROOT = path.resolve(HERE, '..', '..')
const WORK = path.join(ROOT, '.cache', 'vscode-java')
const OUT = path.join(ROOT, 'apps', 'ide', 'public', 'runtime', 'vscode-java')

if (!process.argv.includes('--force') && !WPILIB_YEARS.some((year) => JAVA_WEB_YEARS.includes(year))) {
  console.log('no season in WPILIB_YEARS runs on java-web, skipping (--force builds it)')
  process.exit(0)
}

const patchesOf = (name) => {
  const dir = path.join(HERE, 'patches', name)
  return fs.readdirSync(dir).filter((f) => f.endsWith('.patch')).sort().map((f) => path.join(dir, f))
}

// A repository at a commit with only `paths` checked out and patches/<name>/ applied
function checkout(name, repo, url, commit, paths) {
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'inherit' })
  const head = fs.existsSync(path.join(repo, '.git')) ? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim() : ''
  if (head !== commit) {
    fs.rmSync(repo, { recursive: true, force: true })
    fs.mkdirSync(repo, { recursive: true })
    git('init', '-q')
    git('remote', 'add', 'origin', url)
    git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', commit)
  }
  git('sparse-checkout', 'set', '--no-cone', ...paths)
  git('checkout', '-q', '-f', commit)
  for (const patch of patchesOf(name)) git('apply', patch)
}

// The sources at the release commit. Project Manager's modules import each other through extension.bundle.ts, beside src.
const sources = (name, repo) => checkout(name, repo, EXTENSIONS[name].repo, EXTENSIONS[name].commit, ['/src/', '/package.json', '/extension.bundle.ts'])

const JDTLS_CORE = /^extension\/server\/plugins\/org\.eclipse\.jdt\.ls\.core_[^/]+\.jar$/
const PLUGIN_JAR = /^extension\/server\/plugins\/[^/]+\.jar$/

function javac() {
  const name = process.platform === 'win32' ? 'javac.exe' : 'javac'
  for (const year of JAVA_WEB_YEARS) {
    const file = path.join(ROOT, '.cache', year, 'java-home')
    const home = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : ''
    if (home && fs.existsSync(path.join(home, 'bin', name))) return path.join(home, 'bin', name)
  }
  throw new Error(`No JDK of a java-web season to compile the language server's patched classes. Run \`pnpm fetch-deps --year ${JAVA_WEB_YEARS[0]}\` first.`)
}

// Replaces the classes of the language server's core bundle that patches/jdtls/ changes, compiled from JDT LS's
// sources at the commit the bundle names (Eclipse-SourceReferences), so a new release needs only the patch to apply
function patchLanguageServer(files) {
  const entry = Object.keys(files).find((name) => JDTLS_CORE.test(name))
  if (!entry) throw new Error('The vsix has no org.eclipse.jdt.ls.core bundle')
  const jar = unzipSync(files[entry])
  const manifest = new TextDecoder().decode(jar['META-INF/MANIFEST.MF']).replace(/\r?\n /g, '')
  const commit = /^Eclipse-SourceReferences:.*;commitId=([0-9a-f]{40})/m.exec(manifest)?.[1]
  if (!commit) throw new Error(`${entry} names no source commit`)
  const patches = patchesOf('jdtls')
  const changed = [...new Set(patches.flatMap((patch) => [...fs.readFileSync(patch, 'utf8').matchAll(/^\+\+\+ b\/(.+\.java)$/gm)].map((m) => m[1])))]
  const repo = path.join(WORK, 'jdtls')
  checkout('jdtls', repo, 'https://github.com/eclipse-jdtls/eclipse.jdt.ls.git', commit, changed.map((file) => `/${file}`))

  const work = path.join(WORK, 'jdtls-build')
  const plugins = path.join(work, 'plugins')
  const out = path.join(work, 'classes')
  fs.rmSync(work, { recursive: true, force: true })
  fs.mkdirSync(plugins, { recursive: true })
  try {
    const classpath = Object.entries(files)
      .filter(([name]) => PLUGIN_JAR.test(name))
      .map(([name, bytes]) => {
        const file = path.join(plugins, path.basename(name))
        fs.writeFileSync(file, bytes)
        return file
      })
    // The class path of every plugin is too long for a Windows command line
    const args = path.join(work, 'javac.args')
    const quote = (arg) => `"${arg.replaceAll('\\', '\\\\')}"`
    fs.writeFileSync(args, ['-cp', classpath.join(path.delimiter), ...changed.map((file) => path.join(repo, file))].map(quote).join('\n'))
    // As the season's Java code: string concatenation links on first use, about 0.2 ms a site on java-web
    execFileSync(javac(), ['-J-Xmx512m', '--release', '21', '-XDstringConcat=inline', '-encoding', 'UTF-8', '-g', '-nowarn', '-proc:none', '-d', out, `@${args}`], { stdio: 'inherit' })
    // A class and its nested classes, all of which javac wrote again
    const ofChanged = changed.map((file) => file.replace(/^.*?\/src\//, '').replace(/\.java$/, ''))
    const replaced = (name) => ofChanged.some((cls) => name === `${cls}.class` || (name.startsWith(`${cls}$`) && name.endsWith('.class')))
    const result = Object.fromEntries(Object.entries(jar).filter(([name]) => !replaced(name)))
    for (const file of fs.readdirSync(out, { recursive: true })) {
      const name = file.split(path.sep).join('/')
      if (name.endsWith('.class')) result[name] = fs.readFileSync(path.join(out, file))
    }
    files[entry] = zipSync(result, { level: 9, mtime: new Date(1980, 0, 1) })
    console.log(`vscode-java language server: ${changed.length} patched source files in ${path.basename(entry)}`)
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

async function vsix({ version, vsix: url, vsixSha256 }, name) {
  const file = path.join(WORK, `${name}-${version}.vsix`)
  if (!fs.existsSync(file)) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()))
  }
  const bytes = fs.readFileSync(file)
  const hash = createHash('sha256').update(bytes).digest('hex')
  if (hash !== vsixSha256) throw new Error(`${file}: sha256 ${hash}, expected ${vsixSha256}`)
  return unzipSync(bytes)
}

const shim = (file) => path.join(HERE, 'shims', file)
const gitShim = (file) => path.join(ROOT, 'packages', 'vscode-git', 'shims', file)
const dep = (module) => path.join(HERE, 'node_modules', module)
const MAIN = 'dist/browser/extension.js'

// The language client packages export their node builds only under the `node` condition, which a browser bundle
// does not use. Each sits at lib/node/main.js, two folders above the lib/common/api.js of its main export.
const lspNodeBuilds = {
  name: 'lsp-node-builds',
  async resolveId(source, importer) {
    const name = /^(vscode-languageclient|vscode-languageserver-protocol|vscode-jsonrpc)\/node$/.exec(source)?.[1]
    if (!name) return null
    const main = await this.resolve(name, importer, { skipSelf: true })
    if (!main) return null
    return path.join(path.dirname(main.id), '..', 'node', 'main.js')
  }
}

async function bundle(name, src, out) {
  const problems = []
  const alias = {
    // fs/promises is not used; fs-extra must come before fs, which would take it as a prefix
    'fs-extra': shim('fs-extra.js'),
    fs: shim('fs.js'),
    child_process: shim('child_process.js'),
    os: shim('os.js'),
    net: shim('unavailable.js'),
    crypto: shim('unavailable.js'),
    readline: shim('unavailable.js'),
    '@octokit/rest': shim('unavailable.js'),
    globby: shim('unavailable.js'),
    glob: shim('glob.js'),
    'jdk-utils': shim('jdk-utils.js'),
    winston: shim('winston.js'),
    chokidar: shim('chokidar.js'),
    '@redhat-developer/vscode-redhat-telemetry': shim('redhat-telemetry.js'),
    'vscode-extension-telemetry-wrapper': shim('telemetry-wrapper.js'),
    'vscode-tas-client': shim('tas-client.js'),
    // A package of its own for the one function that lodash has
    'lodash.findindex': dep('lodash/findIndex.js'),
    uuid: shim('uuid.js'),
    perf_hooks: shim('perf-hooks.js'),
    util: gitShim('small.js'),
    timers: gitShim('timers.js'),
    process: gitShim('process.js'),
    'process/': gitShim('process.js'),
    path: dep('path-browserify'),
    events: dep('events'),
    stream: dep('readable-stream'),
    string_decoder: dep('string_decoder'),
    buffer: dep('buffer'),
    // The extension's own sources, for the entry
    [`vscode-${name}-src`]: src
  }
  const build = await rolldown({
    input: path.join(HERE, 'replacements', `${name}.ts`),
    platform: 'browser',
    external: ['vscode', '@github/copilot-language-server'],
    // The node builds of vscode-languageclient and vscode-jsonrpc, which start the server as a child process. Their
    // browser fields point at the builds for web workers.
    resolve: { modules: ['node_modules', path.join(HERE, 'node_modules')], alias, aliasFields: [], mainFields: ['module', 'main'] },
    transform: {
      // Where the extension is, as the IDE registered it
      define: { global: 'globalThis', __dirname: `(globalThis.frcDevWasmJava.extensions['${name}'].path + '/dist')` },
      inject: { process: gitShim('process.js'), Buffer: [dep('buffer'), 'Buffer'], setImmediate: [gitShim('timers.js'), 'setImmediate'], clearImmediate: [gitShim('timers.js'), 'clearImmediate'] }
    },
    plugins: [lspNodeBuilds],
    // A module that is left out would fail when the extension loads, so every one is reported
    onLog(level, log) {
      if (log.code === 'UNRESOLVED_IMPORT' || log.code === 'MISSING_EXPORT') problems.push(log.message)
    }
  })
  await build.write({ file: path.join(out, MAIN), format: 'cjs', minify: true, codeSplitting: false })
  await build.close()
  if (problems.length > 0) throw new Error(problems.join('\n'))
}

// The manifest for the browser: its entry, the settings the browser needs as defaults, and the delegate commands of its
// language server bundles, which the client registers when the server leaves them out (patches/java)
function manifest(files, settings) {
  const m = JSON.parse(new TextDecoder().decode(files['extension/package.json']))
  delete m.main
  delete m.type
  m.browser = `./${MAIN}`
  if (Object.keys(settings).length) m.contributes.configurationDefaults = { ...m.contributes.configurationDefaults, ...settings }
  const commands = (m.contributes.javaExtensions ?? []).flatMap((jar) => delegateCommands(files[path.posix.join('extension', jar)]))
  if (commands.length) m.frcDevWasmDelegateCommands = commands
  return JSON.stringify(m, null, 2)
}

// The command ids of a bundle's org.eclipse.jdt.ls.core.delegateCommandHandler extensions
function delegateCommands(jar) {
  const xml = new TextDecoder().decode(unzipSync(jar, { filter: (file) => file.name === 'plugin.xml' })['plugin.xml'])
  const handlers = xml.match(/<extension\b[^>]*\bpoint="org\.eclipse\.jdt\.ls\.core\.delegateCommandHandler"[\s\S]*?<\/extension>/g) ?? []
  return handlers.flatMap((handler) => [...handler.matchAll(/<command\s+id="([^"]+)"/g)].map((match) => match[1]))
}

// What java-web needs to list a folder under /app/: its names, with a slash after each folder, as `ls -p` prints them
function writeListings(dir) {
  const names = fs.readdirSync(dir, { withFileTypes: true }).map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).filter((n) => n !== 'java-web.list').sort()
  fs.writeFileSync(path.join(dir, 'java-web.list'), `${names.join('\n')}\n`)
  for (const name of names) if (name.endsWith('/')) writeListings(path.join(dir, name))
}

async function buildExtension(name) {
  const extension = EXTENSIONS[name]
  const repo = path.join(WORK, name)
  const out = path.join(OUT, name)
  sources(name, repo)
  const files = await vsix(extension, name)
  if (name === 'java') patchLanguageServer(files)
  fs.rmSync(out, { recursive: true, force: true })
  await bundle(name, path.join(repo, 'src'), out)
  for (const [entry, bytes] of Object.entries(files)) {
    if (!entry.startsWith('extension/') || entry.endsWith('/')) continue
    const file = entry.slice('extension/'.length)
    if (!extension.keep.some((re) => re.test(file))) continue
    fs.mkdirSync(path.join(out, path.dirname(file)), { recursive: true })
    fs.writeFileSync(path.join(out, file), bytes)
  }
  fs.writeFileSync(path.join(out, 'package.json'), manifest(files, extension.settings))
  const list = fs
    .readdirSync(out, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(out, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
  writeListings(out)
  fs.writeFileSync(path.join(out, 'files.json'), JSON.stringify(list))
  console.log(`vscode-java ${name} ${extension.version}: ${list.length} files, ${fs.statSync(path.join(out, MAIN)).size} bytes of code`)
}

fs.mkdirSync(WORK, { recursive: true })
fs.rmSync(OUT, { recursive: true, force: true })
for (const name of Object.keys(EXTENSIONS)) await buildExtension(name)
