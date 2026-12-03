import type { Change } from './wasi'
import type { Files } from './files'
import { relativizeArgs } from './paths'
import { snapshot } from './snapshot'
import type { WorkerMessage, WorkerRequest } from './coreutils.worker'

const WASM_URL = new URL(`${import.meta.env.BASE_URL}runtime/terminal/coreutils.wasm`, window.location.href)

export interface RunRequest {
  command: string
  args: string[]
  env: Record<string, string>
  cwd: string
  stdin?: Uint8Array
  stdoutIsTty: boolean
  maxOutput?: number
  onOutput(fd: 1 | 2, data: Uint8Array): void
  onStatus(text: string): void
  signal: AbortSignal
}

async function apply(files: Files, changes: Change[]): Promise<void> {
  for (const change of changes) {
    if (change.op === 'delete') await files.remove(change.path, true)
    else if (change.op === 'mkdir') await files.mkdir(change.path)
    else await files.write(change.path, change.data)
  }
}

// The bytes of a view, as a buffer that can be handed over without a copy
function ownBuffer(data: Uint8Array): ArrayBuffer | undefined {
  return data.byteOffset === 0 && data.byteLength === data.buffer.byteLength && data.buffer instanceof ArrayBuffer ? data.buffer : undefined
}

function transferable(message: WorkerRequest): Transferable[] {
  const buffers = new Set<ArrayBuffer>()
  const add = (data?: Uint8Array) => {
    const own = data && ownBuffer(data)
    if (own) buffers.add(own)
  }
  add(message.stdin)
  for (const entry of message.entries) add(entry.data)
  return [...buffers]
}

// One download and compile for every terminal
let compiled: Promise<WebAssembly.Module> | undefined

async function download(onStatus: (text: string) => void): Promise<WebAssembly.Module> {
  const response = await fetch(WASM_URL)
  const type = response.headers.get('content-type') ?? ''
  if (!response.ok || type.includes('html')) throw new Error('coreutils is not built. Run pnpm build:terminal and reload.')
  const total = response.headers.has('content-encoding') ? 0 : Number(response.headers.get('content-length')) || 0
  const chunks: Uint8Array[] = []
  let loaded = 0
  const reader = response.body!.getReader()
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    chunks.push(chunk.value)
    loaded += chunk.value.length
    const mb = (n: number) => (n / 1024 / 1024).toFixed(1)
    onStatus(`Loading coreutils ${mb(loaded)}${total ? ` of ${mb(total)}` : ''} MB`)
  }
  const wasm = new Uint8Array(loaded)
  let at = 0
  for (const chunk of chunks) {
    wasm.set(chunk, at)
    at += chunk.length
  }
  const module = await WebAssembly.compile(wasm)
  onStatus('')
  return module
}

function load(onStatus: (text: string) => void): Promise<WebAssembly.Module> {
  compiled ??= download(onStatus).catch((error) => {
    compiled = undefined
    throw error
  })
  return compiled
}

// Runs one uutils coreutils command in a worker. The files it needs are copied in first and its
// changes are written back afterwards, so the command itself never waits on storage.
export class Coreutils {
  private worker: Worker | undefined

  constructor(private readonly files: Files) {}

  async run(request: RunRequest): Promise<number> {
    const { command, signal } = request
    const module = await load(request.onStatus)
    signal.throwIfAborted()
    const entries = await snapshot(this.files, command, request.args, request.cwd)
    signal.throwIfAborted()

    const worker = (this.worker ??= new Worker(new URL('./coreutils.worker.ts', import.meta.url), { type: 'module' }))
    const message: WorkerRequest = {
      module,
      args: [command, ...relativizeArgs(command, request.args, request.cwd)],
      env: Object.entries(request.env).map(([k, v]) => `${k}=${v}`),
      cwd: request.cwd,
      stdin: request.stdin,
      stdoutIsTty: request.stdoutIsTty,
      maxOutput: request.maxOutput,
      entries
    }
    const result = await new Promise<Extract<WorkerMessage, { type: 'done' }>>((resolve, reject) => {
      const stop = () => {
        worker.terminate()
        this.worker = undefined
        reject(signal.reason)
      }
      signal.addEventListener('abort', stop, { once: true })
      worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
        const m = event.data
        if (m.type === 'output') request.onOutput(m.fd, m.data)
        else {
          signal.removeEventListener('abort', stop)
          if (m.type === 'done') resolve(m)
          else reject(new Error(m.message))
        }
      }
      worker.onerror = (event) => {
        signal.removeEventListener('abort', stop)
        worker.terminate()
        this.worker = undefined
        reject(new Error(event.message))
      }
      worker.postMessage(message, transferable(message))
    })
    await apply(this.files, result.changes)
    return result.code
  }

  dispose(): void {
    this.worker?.terminate()
    this.worker = undefined
  }
}
