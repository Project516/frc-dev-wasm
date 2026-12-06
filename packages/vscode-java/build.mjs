// Builds Red Hat's Language Support for Java (with the Eclipse JDT language server) and Project Manager for Java
// for the browser into apps/ide/public/runtime/vscode-java/<name>/: their sources at the release tag with
// patches/<name>/ applied, bundled with Node's modules replaced by shims/, plus the resources of the released
// vsix (the language server, schemas, snippets, webview pages). Skips unless a season of WPILIB_YEARS runs on
// java-web, since the language server needs Java 21 and CheerpJ is Java 17; `--force` builds anyway.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { unzipSync } from 'fflate'
import { rolldown } from 'rolldown'
import { JAVA_WEB_YEARS, WPILIB_YEARS } from '../runtime/src/years.ts'

// The release of each extension: its repository and the commit of its tag, and the vsix to take resources from
// with its sha256. `keep` picks the vsix files that the browser needs.
const EXTENSIONS = {
  java: {
    version: '1.55.0',
    repo: 'https://github.com/redhat-developer/vscode-java.git',
    commit: '6109b9a755b88747aac9865b2ff9f3864472d2df',
    vsix: 'https://github.com/redhat-developer/vscode-java/releases/download/v1.55.0/vscode-java-1.55.0-995.vsix',
    vsixSha256: '011639c3ee347b9591895bfc77d8cf28f836c053d0a49ae4a83efe9dc473a603',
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
    version: '0.27.6',
    repo: 'https://github.com/microsoft/vscode-java-dependency.git',
    commit: '79ea88490d76e1b32578564af6b034be73a414d9',
    vsix: 'https://open-vsx.org/api/vscjava/vscode-java-dependency/0.27.6/file/vscjava.vscode-java-dependency-0.27.6.vsix',
    vsixSha256: '51772b9c945b796a7fee46529466f12f16b51648d12ec12e7699a4d94dc36a4a',
    keep: [/^package\.nls\.json$/, /^LICENSE\.txt$/, /^logo\.png$/, /^icons\//, /^images\//, /^resources\//, /^templates\//, /^javaConfig\.json$/, /^server\//],
    settings: {}
  },
  'java-debug': {
    version: '0.59.0',
    repo: 'https://github.com/microsoft/vscode-java-debug.git',
    commit: '158abb70504a277e036c08ff3faca58654099acb',
    vsix: 'https://open-vsx.org/api/vscjava/vscode-java-debug/0.59.0/file/vscjava.vscode-java-debug-0.59.0.vsix',
    vsixSha256: '87627e24dbb5b01137decc0265f043cb08adad22af3c195f1ba39898dafb1588',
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

// The sources at the release commit with patches/<name>/ applied
function sources(name, repo) {
  const { commit } = EXTENSIONS[name]
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'inherit' })
  const head = fs.existsSync(path.join(repo, '.git')) ? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim() : ''
  if (head !== commit) {
    fs.rmSync(repo, { recursive: true, force: true })
    fs.mkdirSync(repo, { recursive: true })
    git('init', '-q')
    git('remote', 'add', 'origin', EXTENSIONS[name].repo)
    git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', commit)
  }
  // Project Manager's modules import each other through extension.bundle.ts, beside src
  git('sparse-checkout', 'set', '--no-cone', '/src/', '/package.json', '/extension.bundle.ts')
  git('checkout', '-q', '-f', commit)
  const patches = path.join(HERE, 'patches', name)
  for (const patch of fs.readdirSync(patches).filter((f) => f.endsWith('.patch')).sort()) git('apply', path.join(patches, patch))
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
    // The debugger imports the converters from where vscode-languageclient 6 had them
    'vscode-languageclient/lib/codeConverter': dep('vscode-languageclient/lib/common/codeConverter.js'),
    'vscode-languageclient/lib/protocolConverter': dep('vscode-languageclient/lib/common/protocolConverter.js'),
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
