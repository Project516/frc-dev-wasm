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
import { createJavaHost } from './host'

const RUNTIME = new URL(`${import.meta.env.BASE_URL}runtime/vscode-java/`, window.location.href)
const SETTING = 'javaLanguageSupport'
const DECLINED = 'frc-dev-wasm.javaLanguageDeclined'

const built = (): Promise<boolean> => fetch(new URL('java/package.json', RUNTIME), { method: 'HEAD' }).then((r) => r.ok, () => false)

async function load(name: 'java' | 'java-dependency') {
  const base = new URL(`${name}/`, RUNTIME)
  const [manifest, files] = await Promise.all([
    fetch(new URL('package.json', base)).then((r) => r.json() as Promise<IExtensionManifest>),
    fetch(new URL('files.json', base)).then((r) => r.json() as Promise<string[]>)
  ])
  // The extension's path is where java-web finds its files too, so the paths it gives the language server work there
  return { manifest, files, base, path: appPath(base).replace(/\/$/, '') }
}

async function start(api: typeof vscode, services: FrcServices, year: string, log: (text: string) => void): Promise<void> {
  const loaded = await Promise.all([load('java'), load('java-dependency')])
  const [java, dependency] = loaded.map(({ path, base, files }) => ({ path, base: base.href, files }))
  const extensions: JavaHost['extensions'] = { java, 'java-dependency': dependency }
  Object.assign(globalThis, { frcDevWasmJava: createJavaHost(api, services, year, extensions, log) })
  // The workbench reads views welcome content once it has restored, and then gets only the latest registration
  await (await getService(ILifecycleService)).when(LifecyclePhase.Eventually)
  await Promise.all(
    loaded.map(({ manifest, files, base, path }) => {
      const extension = registerExtension(manifest, ExtensionHostKind.LocalProcess, { system: true, path })
      for (const file of files) extension.registerFileUrl(file, new URL(file, base).href)
      return extension.whenReady()
    })
  )
}

export async function registerVscodeJava(api: typeof vscode, services: FrcServices, log: (text: string) => void): Promise<void> {
  const year = await services.runtimeYear()
  if (!JAVA_WEB_YEARS.includes(year) || !api.workspace.workspaceFolders?.length || !(await built())) return
  const enabled = () => api.workspace.getConfiguration('wpilib').get<boolean>(SETTING) === true
  let started = false
  const startOnce = () => {
    if (started) return
    started = true
    start(api, services, year, log).catch((error: unknown) => {
      // Turning the setting off and on again tries again
      started = false
      log(`Java language support did not start: ${String(error)}\n`)
    })
  }
  api.workspace.onDidChangeConfiguration((event) => {
    if (!event.affectsConfiguration(`wpilib.${SETTING}`)) return
    if (enabled()) startOnce()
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
        if (choice === 'Turn On') {
          // A workspace value would override the global one
          const config = api.workspace.getConfiguration('wpilib')
          const target = config.inspect<boolean>(SETTING)?.workspaceValue === undefined ? api.ConfigurationTarget.Global : api.ConfigurationTarget.Workspace
          void Promise.resolve(config.update(SETTING, true, target)).catch((error: unknown) => log(`Java language support could not be turned on: ${String(error)}\n`))
        }
        else if (choice) localStorage.setItem(DECLINED, 'true')
      })
  }
  api.workspace.textDocuments.forEach(offer)
  api.workspace.onDidOpenTextDocument(offer)
}
