// The debug adapter protocol over a stream: each message is `Content-Length: <bytes>\r\n\r\n` and that many bytes of
// JSON. Free of VS Code imports so tests/dap.mjs runs it under Node.
export interface DapConnection {
  readable: ReadableStream<Uint8Array>
  writable: WritableStream<Uint8Array>
  close(): void
}

export interface DapAdapter {
  onDidSendMessage(listener: (message: unknown) => unknown): { dispose(): void }
  handleMessage(message: unknown): void
  dispose(): void
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const SEPARATOR = encoder.encode('\r\n\r\n')

export const frame = (message: unknown): Uint8Array => {
  const body = encoder.encode(JSON.stringify(message))
  const head = encoder.encode(`Content-Length: ${body.length}\r\n\r\n`)
  const bytes = new Uint8Array(head.length + body.length)
  bytes.set(head)
  bytes.set(body, head.length)
  return bytes
}

// Splits a byte stream into messages as the bytes arrive
export class Unframer {
  private buffer = new Uint8Array(0)

  push(chunk: Uint8Array): unknown[] {
    const joined = new Uint8Array(this.buffer.length + chunk.length)
    joined.set(this.buffer)
    joined.set(chunk, this.buffer.length)
    this.buffer = joined
    const messages: unknown[] = []
    for (;;) {
      const end = indexOf(this.buffer, SEPARATOR)
      if (end < 0) break
      const length = /Content-Length: *(\d+)/i.exec(decoder.decode(this.buffer.subarray(0, end)))?.[1]
      if (length === undefined) throw new Error('A debug adapter message has no Content-Length')
      const start = end + SEPARATOR.length
      if (this.buffer.length < start + Number(length)) break
      messages.push(JSON.parse(decoder.decode(this.buffer.subarray(start, start + Number(length)))))
      this.buffer = this.buffer.slice(start + Number(length))
    }
    return messages
  }
}

function indexOf(bytes: Uint8Array, pattern: Uint8Array): number {
  outer: for (let i = 0; i + pattern.length <= bytes.length; i++) {
    for (let j = 0; j < pattern.length; j++) if (bytes[i + j] !== pattern[j]) continue outer
    return i
  }
  return -1
}

// A debug adapter that talks to a debug server over a connection. Messages sent before it opens wait for it.
export function connectAdapter(open: () => Promise<DapConnection>, onClosed: (error?: unknown) => void = () => undefined): DapAdapter {
  const listeners = new Set<(message: unknown) => unknown>()
  const connection = open()
  let writer: WritableStreamDefaultWriter<Uint8Array> | undefined
  let disposed = false
  let queue = Promise.resolve()
  // A lost connection ends the session in the workbench, as a debug adapter that exits does
  const fail = (error?: unknown) => {
    if (disposed) return
    for (const listener of [...listeners]) listener({ type: 'event', event: 'terminated', seq: 0 })
    onClosed(error)
  }
  connection
    .then(async (open) => {
      writer = open.writable.getWriter()
      const reader = open.readable.getReader()
      const unframer = new Unframer()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        for (const message of unframer.push(value)) { dapLog('<', message); for (const listener of [...listeners]) listener(message) }
      }
      fail()
    })
    // A failed connection, read or message ends the session
    .catch(fail)
  return {
    onDidSendMessage(listener) {
      listeners.add(listener)
      return { dispose: () => void listeners.delete(listener) }
    },
    handleMessage(message) {
      if (disposed) return
      dapLog('>', message)
      queue = queue.then(async () => {
        await connection
        await writer?.write(frame(message))
      }).catch(fail)
    },
    dispose() {
      disposed = true
      listeners.clear()
      void connection.then((open) => open.close(), () => undefined)
    }
  }
}

// Diagnostic logging, not for merge
function dapLog(dir: string, message: unknown): void {
  const m = message as { type?: string; command?: string; event?: string; body?: unknown; arguments?: unknown; success?: boolean; message?: string }
  const name = m.command ?? m.event ?? ''
  if (/^(threads|stackTrace|scopes|variables|evaluate|source)$/.test(name)) return
  const detail = /^(redefineClasses|hotcodereplace|stopped|output|initialize|attach|launch|setFunctionBreakpoints|setBreakpoints|continue|next)$/.test(name) ? JSON.stringify(m.body ?? m.arguments ?? '').slice(0, 500) : ''
  console.log(`[diag ${(performance.now() / 1000).toFixed(2)}] dap${dir} ${m.type} ${name}${m.success === false ? ` FAILED ${m.message}` : ''} ${detail}`)
}
