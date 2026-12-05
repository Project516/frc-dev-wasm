// Red Hat's Language Support for Java and Project Manager for Java (built by packages/vscode-java), the extensions
// the WPILib 2027 installer bundles. They run in the page's extension host, and the Eclipse JDT language server
// runs in a java-web VM, which needs Java 21 or newer: only seasons on java-web have it. It is off until the user
// turns it on, since the first start takes about a minute and the language server uses over a gigabyte of memory.
import { JAVA_WEB_YEARS, appPath } from '@frc-dev-wasm/runtime'
import type { JavaHost } from '@frc-dev-wasm/vscode-java/host'
import { registerExtension, type IExtensionManifest } from '@codingame/monaco-vscode-api/extensions'
import { getService, ILifecycleService } from '@codingame/monaco-vscode-api/services'
import { LifecyclePhase } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/lifecycle/common/lifecycle'
import { ExtensionHostKind } from '@codingame/monaco-vscode-extensions-service-override'
import type * as vscode from 'vscode'
import type { FrcServices } from '../frc/services'
import { plainText } from '../plainText'
import { javaDebugLoaded, rememberJavaDebug } from './debugEnabled'
import { provideJavaDebugger } from './debugSession'
import { createJavaHost } from './host'

const RUNTIME = new URL(`${import.meta.env.BASE_URL}runtime/vscode-java/`, window.location.href)
const SETTING = 'javaLanguageSupport'
const DECLINED = 'frc-dev-wasm.javaLanguageDeclined'

const built = (): Promise<boolean> => fetch(new URL('java/package.json', RUNTIME), { method: 'HEAD' }).then((r) => r.ok, () => false)

async function load(name: 'java' | 'java-dependency' | 'java-debug') {
  const base = new URL(`${name}/`, RUNTIME)
  const [manifest, files] = await Promise.all([
    fetch(new URL('package.json', base)).then((r) => r.json() as Promise<IExtensionManifest>),
    fetch(new URL('files.json', base)).then((r) => r.json() as Promise<string[]>)
  ])
  // The extension's path is where java-web finds its files too, so the paths it gives the language server work there
  return { manifest, files, base, path: appPath(base).replace(/\/$/, '') }
}

export const JAVA_EXTENSION = 'redhat.java'
export const DEBUG_EXTENSION = 'vscjava.vscode-java-debug'

async function start(api: typeof vscode, services: FrcServices, year: string, log: (text: string) => void): Promise<void> {
  const loaded = await Promise.all([load('java'), load('java-dependency'), load('java-debug')])
  const [java, dependency, debug] = loaded.map(({ path, base, files }) => ({ path, base: base.href, files }))
  const extensions: JavaHost['extensions'] = { java, 'java-dependency': dependency, 'java-debug': debug }
  Object.assign(globalThis, { frcDevWasmJava: createJavaHost(api, services, year, extensions, log) })
  // The workbench reads views welcome content once it has restored, and then gets only the latest registration
  await (await getService(ILifecycleService)).when(LifecyclePhase.Eventually)
  await Promise.all(
    loaded.map(({ manifest, files, base, path }) => {
      const extension = registerExtension(manifest, ExtensionHostKind.LocalProcess, { system: true, path })
      for (const file of files) extension.registerFileUrl(file, new URL(file, base).href)
      console.log(`[diag ${(performance.now() / 1000).toFixed(2)}] registerExtension ${manifest.name}`)
      return extension.whenReady().then(() => console.log(`[diag ${(performance.now() / 1000).toFixed(2)}] ready ${manifest.name}`))
    })
  )
}

export async function registerVscodeJava(api: typeof vscode, services: FrcServices, log: (text: string) => void): Promise<void> {
  const year = await services.runtimeYear()
  if (!JAVA_WEB_YEARS.includes(year) || !api.workspace.workspaceFolders?.length || !(await built())) return
  const enabled = () => api.workspace.getConfiguration('wpilib').get<boolean>(SETTING) === true
  let started: Promise<void> | undefined
  const startOnce = () => {
    if (started) return started
    rememberJavaDebug()
    const attempt = start(api, services, year, log).catch((error: unknown) => {
      // Turning the setting off and on again tries again
      started = undefined
      log(`Java language support did not start: ${String(error)}\n`)
      throw error
    })
    started = attempt
    // The setting's listener has nobody to tell, so the failure is only logged
    attempt.catch(() => undefined)
    return attempt
  }
  // A workspace value would override the global one
  const turnOn = () => {
    const config = api.workspace.getConfiguration('wpilib')
    const target = config.inspect<boolean>(SETTING)?.workspaceValue === undefined ? api.ConfigurationTarget.Global : api.ConfigurationTarget.Workspace
    return Promise.resolve(config.update(SETTING, true, target))
  }
  provideJavaDebugger(async () => {
    const on = enabled()
    if (!on || !javaDebugLoaded) {
      // The debugger's workbench services load with the workbench, so a window that started without them reloads once
      let choice: string | undefined
      if (on) choice = await api.window.showInformationMessage('Reload the window to use the Java debugger.', 'Reload')
      else if (javaDebugLoaded) choice = await api.window.showInformationMessage('Debug Robot Code needs Java language support. The first start takes about a minute and the language server uses over a gigabyte of memory.', 'Turn On')
      else choice = await api.window.showInformationMessage('Debug Robot Code needs Java language support. The first start takes about a minute and the language server uses over a gigabyte of memory. The window reloads once, and then Debug Robot Code works.', 'Turn On')
      if (!choice) return false
      if (!on) await turnOn().catch((error: unknown) => log(`Java language support could not be turned on: ${String(error)}\n`))
      if (!enabled()) return false
      if (!javaDebugLoaded) {
        rememberJavaDebug()
        await api.commands.executeCommand('workbench.action.reloadWindow')
        return false
      }
    }
    try {
      await startOnce()
      await api.window.withProgress({ location: api.ProgressLocation.Notification, title: 'Starting Java language support' }, async () => {
        const java = api.extensions.getExtension<{ serverReady(): Promise<unknown> }>(JAVA_EXTENSION)
        const debug = api.extensions.getExtension(DEBUG_EXTENSION)
        if (!java || !debug) throw new Error('The Java extensions are not registered')
        await Promise.all([java.activate(), debug.activate()])
        await (java.exports as { serverReady(): Promise<unknown> }).serverReady()
      })
      return true
    } catch (error) {
      void api.window.showErrorMessage(plainText(`The Java debugger could not start: ${String(error)}`))
      return false
    }
  })
  api.workspace.onDidChangeConfiguration((event) => {
    if (!event.affectsConfiguration(`wpilib.${SETTING}`)) return
    if (enabled()) void startOnce()
    else if (started) void api.window.showInformationMessage('Reload the window to turn Java language support off.', 'Reload').then((choice) => choice && api.commands.executeCommand('workbench.action.reloadWindow'))
  })
  if (enabled()) return startOnce()

  // Offered when the first Java file opens, until the user turns it on or declines
  let offered = localStorage.getItem(DECLINED) === 'true'
  const offer = (document: vscode.TextDocument) => {
    if (offered || document.languageId !== 'java' || document.uri.scheme !== 'file') return
    offered = true
    void api.window
      .showInformationMessage(
        'Turn on Java language support for code completion, errors as you type and go to definition? The first start takes about a minute and the language server uses over a gigabyte of memory.',
        'Turn On',
        "Don't Ask Again"
      )
      .then((choice) => {
        if (choice === 'Turn On') void turnOn().catch((error: unknown) => log(`Java language support could not be turned on: ${String(error)}\n`))
        else if (choice) localStorage.setItem(DECLINED, 'true')
      })
  }
  api.workspace.textDocuments.forEach(offer)
  api.workspace.onDidOpenTextDocument(offer)
}
