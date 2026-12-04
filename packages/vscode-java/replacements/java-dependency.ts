// Tells the fs shim where the extension is, then activates it
import type * as vscode from 'vscode'
import { mount, mountMemory } from 'fs'
import { activate as activateDependency, deactivate } from 'vscode-java-dependency-src/extension'
import type { JavaHost } from '../host'

export async function activate(context: vscode.ExtensionContext) {
  const { base, files } = (globalThis as unknown as { frcDevWasmJava: JavaHost }).frcDevWasmJava.extensions['java-dependency']
  mount(context.extensionPath, base, files)
  mountMemory([context.globalStorageUri.fsPath, context.storageUri?.fsPath ?? ''])
  return activateDependency(context)
}

export { deactivate }
