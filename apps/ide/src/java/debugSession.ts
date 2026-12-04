// Debug Robot Code: the robot program runs in its own JVM with the debug agent, and the Java debugger, which runs in the
// language server's JVM, attaches to it. Java language support provides the debugger once it is on.
import { ROBOT_DEBUG_PORT } from '@frc-dev-wasm/runtime'
import type * as vscode from 'vscode'
import type { FrcServices } from '../frc/services'

let ensureDebugger: (() => Promise<boolean>) | undefined
// Starts the robot program again when the workbench restarts the session. It attaches to the program the debugger finds.
let robotForAttach: ((session: { id: string; name: string }) => Promise<void>) | undefined
let listeners: vscode.Disposable[] = []

// Set by Java language support. The function resolves to true when the language server and the debugger are running, and
// offers to turn Java language support on when it is off.
export const provideJavaDebugger = (ensure: () => Promise<boolean>) => void (ensureDebugger = ensure)

// Called by the debugger extension before each attach: the first one finds the program that Debug Robot Code started
export const beforeRobotAttach = async (session: { id: string; name: string }): Promise<void> => {
  if (session.name === SESSION_NAME) await robotForAttach?.(session)
}

// Resolves to true when the debugger runs. When it does not, the user knows why.
export async function prepareRobotDebug(): Promise<boolean> {
  if (!ensureDebugger) throw new Error('The Java debugger needs a WPILib 2027 project and the Java extensions of this site')
  return ensureDebugger()
}

export async function startRobotDebug(api: typeof vscode, services: FrcServices, options: { root: string; gui: boolean }): Promise<void> {
  if (!(await prepareRobotDebug())) return
  // One project per window, so the open folder is the project's
  const folder = api.workspace.workspaceFolders?.find((f) => f.uri.path === options.root) ?? api.workspace.workspaceFolders?.[0]
  if (!folder) throw new Error('Debug Robot Code needs an open robot project.')
  const stopListening = () => {
    for (const listener of listeners) listener.dispose()
    listeners = []
  }
  stopListening()
  let session: vscode.DebugSession | undefined
  let ended = false
  // Each robot program has a number. A program that a restart replaces does not end the session.
  let program = 0
  let fresh = false
  const end = () => {
    ended = true
    if (session) void api.debug.stopDebugging(session)
  }
  const startRobot = async () => {
    const mine = ++program
    fresh = await services.simulate({ root: options.root, gui: options.gui, reuseBuild: true, debugPort: ROBOT_DEBUG_PORT, onExit: () => mine === program && end() })
    return fresh
  }
  const stopRobot = () => {
    program++
    return services.stop().catch((error: unknown) => console.error('Stopping the robot program failed', error))
  }
  if (!(await startRobot())) throw new Error('The robot program did not start. See the WPILib terminal.')
  if (ended) return
  // A restart is the same session again: the workbench ends it and attaches once more
  robotForAttach = async (restarted) => {
    if (session && restarted.id !== session.id) return
    if (fresh) {
      fresh = false
      return
    }
    await stopRobot()
    if (!(await startRobot())) throw new Error('The robot program did not start. See the WPILib terminal.')
  }
  const started = Promise.withResolvers<vscode.DebugSession>()
  // The same session starts again after a restart, as a new object
  const startListener = api.debug.onDidStartDebugSession((s) => {
    if (s.configuration.name !== SESSION_NAME) return
    session = s
    started.resolve(s)
  })
  listeners = [
    startListener,
    api.debug.onDidTerminateDebugSession((s) => {
      if (s.id === session?.id) void stopRobot()
    })
  ]
  // The robot waits for a debugger (suspend=y), so it is stopped when the attach fails in any way
  const attached = await Promise.resolve(
    api.debug.startDebugging(folder, { type: 'java', request: 'attach', name: SESSION_NAME, hostName: 'localhost', port: ROBOT_DEBUG_PORT })
  ).catch(async (error: unknown) => {
    stopListening()
    await stopRobot()
    throw error
  })
  if (!attached) {
    stopListening()
    await stopRobot()
    throw new Error('The Java debugger could not attach to the robot program.')
  }
  await started.promise
  // The robot program may have ended while the debugger attached
  if (ended) end()
}

const SESSION_NAME = 'WPILib Java Debug'
