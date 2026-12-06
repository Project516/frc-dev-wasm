// What the IDE offers the Java extensions. globalThis.frcDevWasmJava is set before they are registered.
export interface JavaExtensionFiles {
  // Where the extension is, as the extension host sees it. It is a path in java-web's file system too, so
  // paths the extensions pass to the language server (its bundles) are valid there.
  path: string
  // Where the site serves the extension folder (ends with a slash), and its files
  base: string
  files: readonly string[]
}

// The `java.project` settings that make the language server's project: its source folders, and its libraries as
// paths in the language server's VM, with the jar of the sources of those that have one
export interface JavaProjectSettings {
  sourcePaths: string[]
  referencedLibraries: { include: string[]; sources: Record<string, string> }
}

export interface JavaServerRequest {
  // The arguments of the `java` command vscode-java runs
  args: string[]
  stderr(text: string): void
  stdout(bytes: Uint8Array): void
  exit(code: number): void
}

export interface JavaServer {
  write(bytes: Uint8Array): Promise<void>
  kill(): void
}

// What the debugger extension hands to VS Code as an inline debug adapter
export interface DebugAdapter {
  onDidSendMessage(listener: (message: unknown) => unknown): { dispose(): void }
  handleMessage(message: unknown): void
  dispose(): void
}

export interface JavaHost {
  extensions: Record<'java' | 'java-dependency' | 'java-debug', JavaExtensionFiles>
  // Starts the language server in a JVM of its own
  start(request: JavaServerRequest): Promise<JavaServer>
  projectSettings(): Promise<JavaProjectSettings>
  // A debug adapter that talks to the debug server at this port of the language server's VM
  debugAdapter(port: number): Promise<DebugAdapter>
  // Called before each debug session starts the debug server, a restarted session included
  beforeDebugAttach(session: { id: string; name: string }): Promise<void>
  // Calls the listener when the project's settings change, one call at a time: each waits for the previous one's promise
  onProjectChanged(listener: () => void | Promise<void>): void
  // Has the next start of the language server delete its index of the project. The extension reloads the window after it.
  cleanWorkspace(): void
  // Called before a message that makes the server read this file (a URI): the server gets the message once the file's
  // copy in its VM is current
  refreshFile(uri: string): void
  // The documents (URIs) the workbench is saving now: a save waits for will-save listeners before it writes the file
  pendingSaves(): string[]
  // For tests that find no diagnostics: the server's last publishDiagnostics notifications (noted only while
  // localStorage has frc-dev-wasm.java-trace-diagnostics when the server starts), and what the language client did
  // with them (set by the Java extension once its client exists)
  serverDiagnostics(): string[]
  clientDiagnostics?: () => Promise<unknown>
  // For tests: the delegate commands of the extensions' server bundles that are not client commands (set by the Java
  // extension once its client exists)
  missingDelegateCommands?: () => Promise<string[]>
}
