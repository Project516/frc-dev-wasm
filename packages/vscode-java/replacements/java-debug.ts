// Tells the fs shim where the extension is, then activates it
import type * as vscode from 'vscode'
import { mount, mountMemory } from 'fs'
import { activate as activateDebug, deactivate } from 'vscode-java-debug-src/extension'
import type { JavaHost } from '../host'

export async function activate(context: vscode.ExtensionContext) {
  const { base, files } = (globalThis as unknown as { frcDevWasmJava: JavaHost }).frcDevWasmJava.extensions['java-debug']
  mount(context.extensionPath, base, files)
  mountMemory([context.globalStorageUri.fsPath, context.storageUri?.fsPath ?? ''])
  return activateDebug(context)
}

export { deactivate }
