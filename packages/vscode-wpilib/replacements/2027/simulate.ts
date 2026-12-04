// The robot program runs in the robot JVM instead of a Java debug session. A debugged one waits for the Java debugger.
import type * as vscode from 'vscode'
import { host } from '../host'

export interface ISimulateCommands {
  extensions: string
  environment?: { [key: string]: unknown }
  librarydir: string
  mainclass: string
  stopOnEntry: boolean
  debug: boolean
  workspace: vscode.WorkspaceFolder
}

// Resolves to true when the Java debugger can attach, after asking for what it needs
export const prepareDebugging = (): Promise<boolean> => host().prepareDebugging()

export async function startSimulation(commands: ISimulateCommands): Promise<void> {
  await host().simulate({
    cwd: commands.workspace.uri.fsPath,
    extensions: commands.extensions.split(':').filter(Boolean),
    environment: commands.environment,
    debug: commands.debug
  })
}
