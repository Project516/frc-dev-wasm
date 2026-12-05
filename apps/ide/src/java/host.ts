// What the Java extensions (packages/vscode-java) call in the IDE: the language server in a java-web VM of its own,
// the open project's source files in that VM, and the project's classpath.
import { JdtlsServer, appPath, vendorJarPath, type RuntimeAssets, type VendorJar, type WorkspaceChange } from '@frc-dev-wasm/runtime'
import type { JavaHost, JavaProjectSettings, JavaServerRequest } from '@frc-dev-wasm/vscode-java/host'
import type * as vscode from 'vscode'
import { getService, ITextFileService, StandaloneServices } from '@codingame/monaco-vscode-api/services'
import { TextFileEditorModelState } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/textfile/common/textfiles'
import { GENERATED_SOURCES } from '../frc/generatedSources'
import { connectAdapter, Unframer } from './dap'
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
const LOMBOK_JAR = /(^|\/)lombok-[^/]*\.jar$/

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
  void getService(ITextFileService).then((files) => {
    ;(globalThis as any).frcDevWasmDiagPending = () => files.files.models.filter((m) => m.hasState(2)).map((m) => m.resource.toString())
    files.files.onDidSave((e) => diag(`workbench onDidSave ${e.model.resource.toString()}`))
    files.files.onDidChangeDirty((m) => diag(`workbench dirty=${m.isDirty()} pending=${m.hasState(2)} ${m.resource.path.split('/').pop()}`))
  })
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
  // Lombok's agent runs only for a project that has Lombok: it sees every class that the server loads
  let usesLombok = false
  // Changes seen while the server starts, sent once it runs
  let early: WorkspaceChange[] | undefined
  const send = async (changes: WorkspaceChange[]) => {
    if (!server) return void early?.push(...changes)
    const names = changes.map((c) => c.path.split('/').pop()).join(',').slice(0, 200)
    diag(`copy start ${names}`)
    await server.changeFiles(changes)
    diag(`copy applied ${names}`)
  }
  // Copies into the VM not applied yet. A message to the server waits for them, since it can make the server read the files.
  const copies = new Set<Promise<unknown>>()
  const track = (work: PromiseLike<unknown>) => {
    const copy = Promise.resolve(work)
    copies.add(copy)
    const done = () => copies.delete(copy)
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

    // The file watcher may not have seen the file yet, such as one opened right after it was created
    refreshFile(uri) {
      diag(`refreshFile ${uri.split('/').pop()}`)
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
        properties: [...request.args.filter((arg) => arg.startsWith('-D')).map((arg) => arg.slice(2)), ...addOpens(request.args), ...PLATFORM_PROPERTIES],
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
        onStdout: (bytes) => {
          try { for (const message of lspOut.push(bytes.slice())) lsp('<', message) } catch (error) { diag(`lsp< parse ${String(error)}`) }
          request.stdout(bytes)
        },
        onOutput: (text) => {
          if (text.includes('[diag]')) diag(text.trim())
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
      track(jdtls.changeFiles(early ?? []))
      early = undefined
      for (const { path } of initial) written.add(path)
      // A refresh while the VM started may have found jars that are not in it yet
      await writeNewLibraries(jdtls)
      localStorage.removeItem(CLEAN_KEY + dataFolder(root.path))
      return {
        // The stream passes one part of a message at a time, in order
        write: async (bytes) => {
          const waiting = copies.size
          await Promise.allSettled([...copies])
          if (waiting) diag(`stdin waited for ${waiting} copies`)
          try { for (const message of lspIn.push(bytes)) lsp('>', message) } catch (error) { diag(`lsp> parse ${String(error)}`) }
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

// Diagnostic logging, not for merge
const diag = (text: string) => console.log(`[diag ${(performance.now() / 1000).toFixed(2)}] ${text}`)
const lspIn = new Unframer()
const lspOut = new Unframer()
const lspIds = new Map<string, string>()
const QUIET = /^(textDocument\/(codeLens|semanticTokens.*|documentSymbol|hover|documentHighlight|foldingRange|inlayHint|codeAction|completion|documentLink|signatureHelp|didChange)|codeLens\/resolve|\$\/progress|window\/workDoneProgress.*)$/
function lsp(dir: string, message: unknown): void {
  const m = message as { id?: unknown; method?: string; params?: any; result?: unknown; error?: unknown }
  if (m.method) {
    if (QUIET.test(m.method)) return
    if (m.id !== undefined) lspIds.set(`${dir}${String(m.id)}`, m.method)
    let detail: string
    if (m.method === 'window/logMessage') detail = String(m.params?.message).slice(0, 600)
    else if (m.method === 'initialize') detail = `bundles ${JSON.stringify((m.params?.initializationOptions?.bundles ?? []).map((b: string) => b.split('/').pop()))}`
    else if (m.method === 'client/registerCapability' && m.params?.registrations?.[0]?.method === 'workspace/executeCommand') {
      const commands: string[] = m.params.registrations[0].registerOptions?.commands ?? []
      detail = `executeCommand ${commands.length} commands, buildWorkspace ${commands.includes('vscode.java.buildWorkspace')}, java-debug ${commands.filter((c) => c.startsWith('vscode.java.')).length}, project manager ${commands.filter((c) => c.startsWith('java.project.') || c.startsWith('java.getPackageData')).length}`
    }
    else if (m.method === 'textDocument/publishDiagnostics') {
      if (!/Robot\.java$/.test(String(m.params?.uri))) return
      detail = JSON.stringify((m.params?.diagnostics ?? []).map((d: any) => [d.severity, d.message])).slice(0, 400)
    } else detail = JSON.stringify(m.params ?? '').slice(0, 300)
    diag(`lsp${dir} ${m.method}${m.id !== undefined ? `#${String(m.id)}` : ''} ${detail}`)
  } else if (m.id !== undefined) {
    const key = `${dir === '>' ? '<' : '>'}${String(m.id)}`
    const method = lspIds.get(key)
    if (!method) return
    lspIds.delete(key)
    diag(`lsp${dir} response#${String(m.id)} to ${method} ${JSON.stringify(m.result ?? m.error ?? null).slice(0, 300)}`)
  }
}
