// What the Java extensions (packages/vscode-java) call in the IDE: the language server in a java-web VM of its own,
// the open project's source files in that VM, and the project's classpath.
import { JdtlsServer, appPath, vendorJarPath, type RuntimeAssets, type VendorJar, type WorkspaceChange } from '@frc-dev-wasm/runtime'
import type { JavaHost, JavaProjectSettings, JavaServerRequest } from '@frc-dev-wasm/vscode-java/host'
import type * as vscode from 'vscode'
import { ITextFileService, StandaloneServices } from '@codingame/monaco-vscode-api/services'
import { TextFileEditorModelState } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/textfile/common/textfiles'
import { GENERATED_SOURCES } from '../frc/generatedSources'
import { connectAdapter } from './dap'
import { beforeRobotAttach } from './debugSession'
import type { FrcServices } from '../frc/services'

const RUNTIME = new URL(`${import.meta.env.BASE_URL}runtime/`, window.location.href)
// The last is what annotation processors generate, once a build has written it
const SOURCE_FOLDERS = ['src/main/java', 'src/test/java', GENERATED_SOURCES]
// Java's file names are the only files the language server reads from the project
const JAVA_FILE = /\.java$/
// What java-web reports as os.arch is not one that Equinox knows, so it does not pick its native-capable bundles
const PLATFORM_PROPERTIES = ['osgi.arch=x86_64', 'osgi.os=linux', 'org.osgi.framework.processor=x86-64', 'org.osgi.framework.os.name=Linux']
const REFRESH_DELAY_MS = 2000
const COPY_WAIT_MS = 10_000
const LOMBOK_JAR = /(^|\/)lombok-[^/]*\.jar$/
// Set by tests: the host notes the server's diagnostics notifications. Off, the server's output is not read.
const TRACE_KEY = 'frc-dev-wasm.java-trace-diagnostics'

// `--add-opens module/package=target` is a JVM option. In java-web it is a system property, as in ROBOT_JVM_PROPERTIES.
const addOpens = (args: string[]) =>
  args
    .flatMap((arg, i) => (arg === '--add-opens' ? [args[i + 1]] : arg.startsWith('--add-opens=') ? [arg.slice('--add-opens='.length)] : []))
    .filter((opens) => opens !== undefined && opens !== '')
    .map((opens, i) => `jdk.module.addopens.${i}=${opens}`)

// One folder name per project path: every character other than letters, digits, `.` and `-` is `_` and its code
const dataFolder = (path: string) => path.replace(/[^A-Za-z0-9.-]/g, (c) => `_${c.charCodeAt(0).toString(16).padStart(4, '0')}`)

// Set by Java: Clean Java Language Server Workspace, until the next server start has deleted the project's data folder
const CLEAN_KEY = 'frc-dev-wasm.java-clean.'

type Extensions = JavaHost['extensions']

export function createJavaHost(api: typeof vscode, services: FrcServices, year: string, extensions: Extensions, log: (text: string) => void): JavaHost {
  const folder = api.workspace.workspaceFolders?.[0]
  if (!folder) throw new Error('Java language support needs an open folder')
  const root = folder.uri
  const listeners = new Set<() => void | Promise<void>>()
  // One project change is sent at a time, so the last settings the server gets are the newest
  let notified: Promise<unknown> = Promise.resolve()
  const notify = () => (notified = notified.then(() => Promise.allSettled([...listeners].map(async (listener) => listener()))))
  // Vendor jars of the project by their path in the VM. They are written to the VM when it starts and when they change.
  const vendorJars = new Map<string, VendorJar>()
  const written = new Set<string>()
  let assets: RuntimeAssets | undefined
  let server: JdtlsServer | undefined
  let current = ''
  let sourcePaths: string[] = []
  // The server's last diagnostics notifications, as time, file and whether it had any
  const published: string[] = []
  const decoder = new TextDecoder()
  const notePublished = (bytes: Uint8Array) => {
    const text = decoder.decode(bytes, { stream: true })
    const now = new Date().toISOString().slice(11, 23)
    const either = /"method":"window\/logMessage","params":\{"type":\d,"message":"((?:[^"\\]|\\.)*)"|"method":"textDocument\/publishDiagnostics","params":\{"uri":"([^"]*)","diagnostics":(\[\])?/g
    for (const [, message, uri, empty] of text.matchAll(either)) {
      if (uri !== undefined) published.push(`${now} ${uri.split('/').pop()} ${empty ? 'none' : 'some'}`)
      else if (/Reconcil|Validat|problem|Clearing|uild|Trigger|cancel/i.test(message)) published.push(`${now} LOG ${message.replace(/^.*?\d\d:\d\d\s?[AP]M /, '').slice(0, 160)}`)
    }
    published.splice(0, published.length - 300)
  }
  // Lombok's agent runs only for a project that has Lombok: it sees every class that the server loads
  let usesLombok = false
  // Changes seen while the server starts, sent once it runs
  let early: WorkspaceChange[] | undefined
  const send = async (changes: WorkspaceChange[]) => (server ? server.changeFiles(changes) : void early?.push(...changes))
  // Copies into the VM not applied yet. A message to the server waits for them, since it can make the server read the files.
  // A copy holds messages back for COPY_WAIT_MS at most, so a VM that stops taking files cannot stop the server.
  const copies = new Set<Promise<unknown>>()
  const track = (work: PromiseLike<unknown>) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<void>((resolve) => {
      timer = setTimeout(() => (log(`Java language support: a file copy into the language server took over ${COPY_WAIT_MS / 1000} s\n`), resolve()), COPY_WAIT_MS)
    })
    const copy = Promise.race([Promise.resolve(work), late])
    copies.add(copy)
    const done = () => (clearTimeout(timer), copies.delete(copy))
    void copy.then(done, done)
  }

  const exists = (path: string) => api.workspace.fs.stat(api.Uri.joinPath(root, path)).then(() => true, () => false)

  async function settings(): Promise<JavaProjectSettings> {
    // Without the season's runtime there is no classpath; start() then reports that the server cannot start
    const libraries = await services.javaLibraries(root.path).catch((error: unknown) => (log(`Java language support: ${String(error)}\n`), undefined))
    if (!libraries) return { sourcePaths: [], referencedLibraries: { include: [], sources: {} } }
    assets = libraries.assets
    for (const jar of libraries.vendor) vendorJars.set(vendorJarPath(jar), jar)
    const vendor = libraries.vendor.map(vendorJarPath)
    const sources = Object.fromEntries(libraries.site.flatMap((jar) => (libraries.assets.wpilibSources.has(jar) ? [[jar, libraries.assets.wpilibSources.get(jar)!]] : [])))
    const result: JavaProjectSettings = {
      sourcePaths: (await Promise.all(SOURCE_FOLDERS.map(async (folder) => ((await exists(folder)) ? [folder] : [])))).flat(),
      referencedLibraries: { include: [...vendor, ...libraries.site], sources }
    }
    current = JSON.stringify(result)
    sourcePaths = result.sourcePaths
    usesLombok = libraries.site.some((jar) => LOMBOK_JAR.test(jar))
    return result
  }

  // The Java files under a folder; none when it is not a folder
  async function javaFilesIn(folder: vscode.Uri): Promise<WorkspaceChange[]> {
    const walk = async (dir: vscode.Uri): Promise<vscode.Uri[]> => {
      const entries = await api.workspace.fs.readDirectory(dir).then(undefined, () => [] as [string, vscode.FileType][])
      const found = entries.map(([name, type]) => (type === api.FileType.Directory ? walk(api.Uri.joinPath(dir, name)) : JAVA_FILE.test(name) ? [api.Uri.joinPath(dir, name)] : []))
      return (await Promise.all(found)).flat()
    }
    const uris = await walk(folder)
    // A file deleted since the walk is left out; its delete event follows
    const read = await Promise.all(uris.map((uri) => api.workspace.fs.readFile(uri).then((data) => ({ path: uri.path, data }), () => undefined)))
    return read.filter((change) => change !== undefined)
  }

  const javaFiles = async () => (await Promise.all(SOURCE_FOLDERS.map((folder) => javaFilesIn(api.Uri.joinPath(root, folder))))).flat()

  // The vendor jars not yet in the VM, with their bytes. One that cannot be read is logged and tried again next time.
  async function unwritten(): Promise<{ path: string; data: Uint8Array }[]> {
    const fresh = [...vendorJars].filter(([path]) => !written.has(path))
    const read = await Promise.all(
      fresh.map(([path, jar]) =>
        jar.data().then(
          (data) => ({ path, data }),
          (error: unknown) => void log(`Java language support: ${String(error)}\n`)
        )
      )
    )
    return read.filter((file) => file !== undefined)
  }

  // Writes the jars not yet in the VM. Each counts as written only once its write succeeded.
  async function writeNewLibraries(target: JdtlsServer): Promise<number> {
    let count = 0
    for (const { path, data } of await unwritten()) {
      try {
        target.addLibrary(path, data)
        written.add(path)
        count++
      } catch (error) {
        log(`Java language support: ${String(error)}\n`)
      }
    }
    return count
  }

  // Keeps the VM's copy of the source files up to date. A deleted folder is one change: the VM deletes what is in it.
  function watchSources(refresh: () => void): vscode.Disposable[] {
    const tests = api.Uri.joinPath(root, 'src/test/java').path
    const sources = api.workspace.createFileSystemWatcher(new api.RelativePattern(root, `{src,${GENERATED_SOURCES}}/**`))
    const write = (uri: vscode.Uri) => {
      if (JAVA_FILE.test(uri.path)) track(api.workspace.fs.readFile(uri).then((data) => send([{ path: uri.path, data }]), (error: unknown) => log(`Java language support: ${String(error)}\n`)))
    }
    // A folder moved or unpacked in arrives as one event
    sources.onDidCreate((uri) => {
      // The test folder becomes a source folder with its first file, or when a folder with it inside is moved in
      const holdsTests = uri.path === tests || tests.startsWith(`${uri.path}/`) || uri.path.startsWith(`${tests}/`)
      if (holdsTests && !sourcePaths.includes('src/test/java')) refresh()
      if (JAVA_FILE.test(uri.path)) write(uri)
      else track(javaFilesIn(uri).then((changes) => send(changes), (error: unknown) => log(`Java language support: ${String(error)}\n`)))
    })
    sources.onDidChange(write)
    sources.onDidDelete((uri) => track(send([{ path: uri.path }])))
    return [sources]
  }

  // The libraries change with build.gradle and the vendordeps, and the test and generated folders with their first file
  function watchProject(): { refresh: () => void; disposables: vscode.Disposable[] } {
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const before = current
        void settings()
          .then(async () => {
            // The language server can fetch the new settings before this, so new jars are written either way
            const added = server ? await writeNewLibraries(server) : 0
            if (current !== before || added > 0) void notify()
          })
          .catch((error: unknown) => log(`Java language support: ${String(error)}\n`))
      }, REFRESH_DELAY_MS)
    }
    const watcher = api.workspace.createFileSystemWatcher(new api.RelativePattern(root, `{build.gradle,gradle.properties,vendordeps/*.json,src/test/java,${GENERATED_SOURCES}}`))
    watcher.onDidCreate(refresh)
    watcher.onDidChange(refresh)
    watcher.onDidDelete(refresh)
    return { refresh, disposables: [watcher, { dispose: () => clearTimeout(timer) }] }
  }

  return {
    extensions,
    projectSettings: settings,
    onProjectChanged: (listener) => void listeners.add(listener),
    // The window reloads next, so the running server keeps its folder until the new one starts
    cleanWorkspace: () => localStorage.setItem(CLEAN_KEY + dataFolder(root.path), '1'),
    serverDiagnostics: () => [...published],

    // The file watcher may not have seen the file yet, such as one opened right after it was created
    refreshFile(uri) {
      const file = api.Uri.parse(uri)
      const inSources = [`${root.path}/src/`, `${root.path}/${GENERATED_SOURCES}/`].some((folder) => file.path.startsWith(folder))
      if (file.scheme !== root.scheme || !JAVA_FILE.test(file.path) || !inSources) return
      // A file that cannot be read was deleted, and the watcher deletes it in the VM
      track(api.workspace.fs.readFile(file).then((data) => send([{ path: file.path, data }]), () => undefined))
    },

    pendingSaves: () =>
      StandaloneServices.get(ITextFileService)
        .files.models.filter((model) => model.hasState(TextFileEditorModelState.PENDING_SAVE))
        .map((model) => model.resource.toString()),

    beforeDebugAttach: beforeRobotAttach,

    async debugAdapter(port) {
      const target = server
      if (!target) throw new Error('The Java language server is not running')
      // Connected before the adapter is returned, so a failed connection fails the start of the debug session
      const connection = await target.connect(port)
      return connectAdapter(async () => connection, (error) => (error ? log(`Java debugger: ${String(error)}\n`) : undefined))
    },

    async start(request: JavaServerRequest) {
      const jar = request.args.indexOf('-jar')
      const launcher = jar >= 0 ? request.args[jar + 1] : undefined
      if (!launcher || !assets) throw new Error('The Java language server did not get a launcher or a project')
      const project = watchProject()
      const watchers = [...watchSources(project.refresh), ...project.disposables]
      let exited = false
      const exit = (code: number) => {
        if (exited) return
        exited = true
        for (const watcher of watchers) watcher.dispose()
        server = undefined
        request.exit(code)
      }
      written.clear()
      const initial = await unwritten()
      const data = `/files/frcdevwasm/jdtls/${dataFolder(root.path)}`
      const clean = localStorage.getItem(CLEAN_KEY + dataFolder(root.path)) !== null
      early = []
      const loader = assets.jvmLoader
      const started = async () => JdtlsServer.start({
        loader,
        jar: appPath(new URL(`${year}/frcdevwasm-jdtls.jar`, RUNTIME)),
        server: launcher.replace(/\/plugins\/[^/]+$/, ''),
        launcher,
        properties: [...request.args.filter((arg) => arg.startsWith('-D')).map((arg) => arg.slice(2)), ...addOpens(request.args), ...PLATFORM_PROPERTIES, ...(localStorage.getItem(TRACE_KEY) === null ? [] : ['log.level=ALL'])],
        // The configuration folder is rewritten at every start. The data folder keeps the language server's index of the
        // project and the JDK between visits.
        args: ['-configuration', '/tmp/jdtls-configuration', '-data', data],
        // Lombok's agent is in the Java extension's folder, a path of the VM as well
        javaAgents: usesLombok ? request.args.filter((arg) => arg.startsWith('-javaagent:')).map((arg) => arg.slice('-javaagent:'.length)) : [],
        // The site's base folder, which has the java-web.list files
        listingRoot: appPath(new URL(import.meta.env.BASE_URL, window.location.href)),
        // The JVM's own form, such as -Xmx2G
        maxHeap: request.args.map((arg) => /^-Xmx(\d+[kmgt]?)$/i.exec(arg)?.[1]).find((size) => size !== undefined)?.toLowerCase(),
        // The first batch is applied before the server starts, so a deleted data folder is a fresh index
        files: [...(clean ? [{ path: data }] : []), ...(await javaFiles())],
        libraries: initial,
        onStdout: localStorage.getItem(TRACE_KEY) === null ? request.stdout : (bytes) => (notePublished(bytes), request.stdout(bytes)),
        onOutput: (text) => {
          const g = globalThis as unknown as { frcDevWasmStderr?: string }
          g.frcDevWasmStderr = ((g.frcDevWasmStderr ?? '') + text).slice(-400_000)
          request.stderr(text)
        },
        onExit: exit
      })
      const jdtls = await started().catch((error: unknown) => {
        for (const watcher of watchers) watcher.dispose()
        early = undefined
        throw error
      })
      server = jdtls
      ;(globalThis as unknown as { frcDevWasmDumpThreads?: () => Promise<void> }).frcDevWasmDumpThreads = () => jdtls.changeFiles([{ path: '/tmp/frcdevwasm-dump', data: new Uint8Array() }])
      track(jdtls.changeFiles(early ?? []))
      early = undefined
      for (const { path } of initial) written.add(path)
      // A refresh while the VM started may have found jars that are not in it yet
      await writeNewLibraries(jdtls)
      localStorage.removeItem(CLEAN_KEY + dataFolder(root.path))
      return {
        // The stream passes one part of a message at a time, in order
        write: async (bytes) => {
          await Promise.allSettled([...copies])
          jdtls.write(bytes)
        },
        // Removing the VM ends it without an exit code
        kill: () => {
          jdtls.kill()
          exit(0)
        }
      }
    }
  }
}
