import type * as vscode from 'vscode'

const NAME = 'WPILib'

// Collects text and writes it at most once per `delayMs`. Call flush before any other write to the same sink.
export function batchWrites(write: (text: string) => void, delayMs = 50) {
  let pending = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    clearTimeout(timer)
    timer = undefined
    if (!pending) return
    const text = pending
    pending = ''
    write(text)
  }
  return {
    push(text: string) {
      pending += text
      timer ??= setTimeout(flush, delayMs)
    },
    flush
  }
}

// A pseudoterminal that build and simulation output goes to, mirrored in an output channel.
export function createOutput(api: typeof vscode) {
  const channel = api.window.createOutputChannel(NAME)
  // VS Code reads and writes the channel's whole log file each time it saves an append
  const mirror = batchWrites((text) => channel.append(text), 1000)
  const emitter = new api.EventEmitter<string>()
  let terminal: vscode.Terminal | undefined
  let opened = false
  let pending: string[] = []

  const pty: vscode.Pseudoterminal = {
    onDidWrite: emitter.event,
    open() {
      opened = true
      for (const text of pending) emitter.fire(text)
      pending = []
    },
    close() {
      terminal = undefined
      opened = false
    }
  }

  function ensureTerminal(): vscode.Terminal {
    terminal ??= api.window.createTerminal({ name: NAME, pty })
    return terminal
  }

  return {
    // Output channel only, for messages that should not open the terminal
    log(text: string) {
      mirror.push(text)
    },
    write(text: string) {
      mirror.push(text)
      ensureTerminal()
      const data = text.replace(/\r?\n/g, '\r\n')
      if (opened) emitter.fire(data)
      else pending.push(data)
    },
    showTerminal() {
      ensureTerminal().show()
    }
  }
}
