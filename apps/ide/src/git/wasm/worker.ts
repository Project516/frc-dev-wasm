// Runs git (the WebAssembly build in packages/git-wasm) on a repository in the origin private file
// system or in a folder opened from disk. git reads files as it needs them: through synchronous
// access handles in the origin private file system, and through File snapshots and FileReaderSync
// on disk. What git changed is written back afterwards.
import { GitHost, type Changes, type LazyFile } from '@frc-dev-wasm/git-wasm/host'
import { authFor } from './authFor'
import { OPFS_STORE, exactBytes } from '../../opfsStore'
import { inBatches } from '../../pool'

export const HOME = '/home/frc'

export interface RunRequest {
  type: 'run'
  args: string[]
  env: Record<string, string>
  // Workspace paths, such as /workspace/MyRobot. git looks for the repository from `dir`, the
  // directory after its -C options, up to `limit`.
  cwd: string
  dir: string
  limit: string
  // A folder opened from disk and the workspace path it appears at. Without it, the origin private
  // file system.
  disk?: { handle: FileSystemDirectoryHandle; base: string }
  input?: Uint8Array
  // The folder of git.mjs and git.wasm
  runtime: string
  // CORS proxy for remotes, and Authorization headers by host
  proxy?: string
  auth: Record<string, string>
  // Whether the output is shown in the terminal, and its width
  tty: boolean
  columns: number
}

export type WorkerMessage =
  | { type: 'out'; data: Uint8Array }
  | { type: 'err'; data: Uint8Array }
  | { type: 'done'; status: number; changed: string[]; removed: string[] }
  | { type: 'error'; message: string; stack?: string }
  | { type: 'released'; held: boolean }

let host: Promise<GitHost> | undefined
const loadHost = (runtime: string) =>
  (host ??= (async () => {
    const [{ default: createGit }, wasmModule] = await Promise.all([
      import(/* @vite-ignore */ new URL('git.mjs', runtime).href),
      WebAssembly.compileStreaming(fetch(new URL('git.wasm', runtime)))
    ])
    return new GitHost(createGit, wasmModule)
  })().catch((e: unknown) => {
    host = undefined
    throw e
  }))

const split = (path: string) => path.split('/').filter(Boolean)

const WALK_CONCURRENCY = 16
const OPEN_CONCURRENCY = 16
const WRITE_CONCURRENCY = 8
const WRITE_CHUNK = 8 * 1024 * 1024
// More paths in one release than this close everything
const MAX_RELEASE_PATHS = 50
const MAX_STALE_PATHS = 200

const isNamed = (e: unknown, name: string) => e instanceof DOMException && e.name === name
const inside = (path: string, base: string) => base === '/' || path === base || path.startsWith(`${base}/`)

// Where files come from: the folder at workspace path `base`
interface Source {
  root: FileSystemDirectoryHandle
  base: string
  disk: boolean
}

const opfsStore = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(OPFS_STORE)

async function sourceOf(request: RunRequest): Promise<Source> {
  return request.disk ? { root: request.disk.handle, base: request.disk.base, disk: true } : { root: await opfsStore(), base: '', disk: false }
}

async function directory(source: Source, path: string, create = false): Promise<FileSystemDirectoryHandle> {
  let dir = source.root
  for (const part of split(path.slice(source.base.length))) dir = await dir.getDirectoryHandle(part, { create })
  return dir
}

// The repository that holds `dir`, or `dir` itself outside one
async function findRoot(source: Source, dir: string, limit: string): Promise<{ root: string; inRepository: boolean }> {
  for (let path = dir; path === limit || path.startsWith(`${limit}/`); path = path.slice(0, path.lastIndexOf('/'))) {
    const folder = await directory(source, path).catch(() => undefined)
    const git = await folder?.getDirectoryHandle('.git').catch(() => folder.getFileHandle('.git').catch(() => undefined))
    if (git) return { root: path, inRepository: true }
  }
  return { root: dir, inRepository: false }
}

// A tree mounted for git: `memfs` is where git sees it, `source` and `path` where it comes from.
// Files are keyed by their path in the tree, with the handle git reads them through.
interface Mount {
  memfs: string
  source: Source
  path: string
  dirs: Set<string>
  files: Map<string, { file: LazyFile; sync?: FileSystemSyncAccessHandle }>
  // Paths the page wrote while the mount stayed open: their files are closed, and the next command
  // looks them up again
  stale: Set<string>
  // The one file the mount holds, for the home folder
  only?: string
}

// Lists the tree below `root`, a level at a time with a bounded number of folders open at once
async function walk(root: FileSystemDirectoryHandle, prefix: string, dirs: Set<string>, found: Array<[string, FileSystemFileHandle]>, depth = Infinity): Promise<void> {
  let level: Array<[FileSystemDirectoryHandle, string]> = [[root, prefix]]
  for (let remaining = depth; level.length && remaining > 0; remaining--) {
    const next: Array<[FileSystemDirectoryHandle, string]> = []
    await inBatches(level, WALK_CONCURRENCY, async ([dir, base]) => {
      for await (const [name, handle] of dir.entries()) {
        const path = base ? `${base}/${name}` : name
        if (handle instanceof FileSystemFileHandle) found.push([path, handle])
        else {
          dirs.add(path)
          next.push([handle as FileSystemDirectoryHandle, path])
        }
      }
    })
    level = next
  }
}

const reader = new FileReaderSync()

async function openFile(path: string, handle: FileSystemFileHandle, disk: boolean) {
  const file = await handle.getFile()
  // Folders from disk have no synchronous access handles, but a File can be read synchronously
  if (disk) {
    const read = (buffer: Uint8Array, position: number) => {
      const bytes = new Uint8Array(reader.readAsArrayBuffer(file.slice(position, position + buffer.length)))
      buffer.set(bytes)
      return bytes.length
    }
    return { file: { path, size: file.size, mtime: file.lastModified, read } }
  }
  const sync = await handle.createSyncAccessHandle()
  return { file: { path, size: file.size, mtime: file.lastModified, read: (buffer: Uint8Array, position: number) => sync.read(buffer, { at: position }) }, sync }
}

function close(mount: Mount, under?: string): void {
  for (const [path, entry] of mount.files) {
    if (under !== undefined && path !== under && !path.startsWith(`${under}/`)) continue
    entry.sync?.close()
    mount.files.delete(path)
  }
}

async function openInto(mount: Mount, found: Array<[string, FileSystemFileHandle]>): Promise<void> {
  await inBatches(found, OPEN_CONCURRENCY, async ([path, handle]) => {
    mount.files.set(path, await openFile(path, handle, mount.source.disk))
  })
}

async function open(mount: Omit<Mount, 'files' | 'stale'>, found: Array<[string, FileSystemFileHandle]>): Promise<Mount> {
  const opened: Mount = { ...mount, files: new Map(), stale: new Set() }
  try {
    await openInto(opened, found)
    return opened
  } catch (e) {
    close(opened)
    throw e
  }
}

async function repositoryMount(source: Source, root: string, inRepository: boolean): Promise<Mount> {
  const mount = { memfs: root, source, path: root, dirs: new Set<string>() }
  const found: Array<[string, FileSystemFileHandle]> = []
  if (inRepository) {
    await walk(await directory(source, root), '', mount.dirs, found)
    return open(mount, found)
  }
  // Outside a repository git only needs to see what exists, as clone and init check their target
  await walk(await directory(source, root), '', mount.dirs, found, 2)
  return { ...mount, stale: new Set(), files: new Map(found.map(([path]) => [path, { file: { path, size: 0, mtime: 0, read: () => 0 } }])) }
}

// The home folder holds only the global configuration, kept at the top of the store (~ in the workbench)
async function homeMount(): Promise<Mount> {
  const source: Source = { root: await opfsStore(), base: '', disk: false }
  const config = await source.root.getFileHandle('.gitconfig').catch(() => undefined)
  return open({ memfs: HOME, source, path: '', dirs: new Set(), only: '.gitconfig' }, config ? [['.gitconfig', config]] : [])
}

// The mounts of the last repository in the origin private file system stay open for its next
// command. Files the page writes are closed and looked up again, or everything is closed when a
// write is too wide to follow. Folders from disk can change outside the browser.
let session: { root: string; mounts: Mount[] } | undefined

function closeSession(): void {
  for (const mount of session?.mounts ?? []) close(mount)
  session = undefined
}

// The path of a mount's file or folder in the store
const fullPath = (mount: Mount, path: string) => (path ? `${mount.path}/${path}` : mount.path)

const relative = (mount: Mount, path: string): string | undefined =>
  mount.only ? (path === `/${mount.only}` ? mount.only : undefined) : inside(path, mount.path) ? path.slice(mount.path.length + 1) : undefined

// The page is about to write `paths`, store paths. Closes their files and marks them to be looked up
// again. Returns whether files stay open.
function release(paths: string[] | undefined): boolean {
  if (!session) return false
  if (!paths || paths.length > MAX_RELEASE_PATHS) {
    closeSession()
    return false
  }
  for (const mount of session.mounts) {
    for (const path of paths) {
      // A write to the mount's folder or one above it can change anything in it
      if (!mount.only && inside(mount.path, path)) {
        closeSession()
        return false
      }
      const rel = relative(mount, path)
      if (rel === undefined) continue
      close(mount, rel)
      mount.stale.add(rel)
    }
    if (mount.stale.size > MAX_STALE_PATHS) {
      closeSession()
      return false
    }
  }
  return true
}

function forget(mount: Mount, path: string): void {
  close(mount, path)
  for (const dir of mount.dirs) if (dir === path || dir.startsWith(`${path}/`)) mount.dirs.delete(dir)
}

function addParents(mount: Mount, path: string): void {
  for (let slash = path.lastIndexOf('/'); slash > 0; slash = path.lastIndexOf('/', slash - 1)) mount.dirs.add(path.slice(0, slash))
}

// The file or folder `name` of `parent`, or undefined when there is none
async function lookup(parent: FileSystemDirectoryHandle, name: string): Promise<FileSystemHandle | undefined> {
  try {
    return await parent.getFileHandle(name)
  } catch (e) {
    if (isNamed(e, 'NotFoundError')) return undefined
    if (!isNamed(e, 'TypeMismatchError')) throw e
  }
  return parent.getDirectoryHandle(name).catch((e) => (isNamed(e, 'NotFoundError') ? undefined : Promise.reject(e)))
}

// Reads what is at `path` now, after the page wrote there: a file is opened, a folder is listed again
async function resync(mount: Mount, path: string): Promise<void> {
  forget(mount, path)
  const slash = path.lastIndexOf('/')
  const parent = await directory(mount.source, fullPath(mount, path.slice(0, Math.max(slash, 0)))).catch((e) => (isNamed(e, 'NotFoundError') || isNamed(e, 'TypeMismatchError') ? undefined : Promise.reject(e)))
  const found = await (parent && lookup(parent, path.slice(slash + 1)))
  if (!found) return
  if (found instanceof FileSystemFileHandle) {
    addParents(mount, path)
    await openInto(mount, [[path, found]])
    return
  }
  if (mount.only) return
  addParents(mount, path)
  mount.dirs.add(path)
  const files: Array<[string, FileSystemFileHandle]> = []
  await walk(found as FileSystemDirectoryHandle, path, mount.dirs, files)
  await openInto(mount, files)
}

async function refresh(mount: Mount): Promise<void> {
  // Folders first
  const paths = [...mount.stale].sort()
  mount.stale.clear()
  for (const path of paths) await resync(mount, path)
}

async function mountsFor(request: RunRequest): Promise<Mount[]> {
  const source = await sourceOf(request)
  if (!source.disk && session && inside(request.dir, session.root)) {
    try {
      for (const mount of session.mounts) await refresh(mount)
      return session.mounts
    } catch {
      closeSession()
    }
  }
  closeSession()
  const { root, inRepository } = await findRoot(source, request.dir, request.limit)
  const mounts: Mount[] = []
  try {
    mounts.push(await repositoryMount(source, root, inRepository), await homeMount())
  } catch (e) {
    for (const mount of mounts) close(mount)
    throw e
  }
  if (inRepository && !source.disk) session = { root, mounts }
  return mounts
}

async function writeFile(handle: FileSystemFileHandle, data: Uint8Array): Promise<void> {
  // Not a sync access handle: writing through one leaves the modification time as it was
  const writable = await handle.createWritable()
  // Chunks keep a large pack from being in memory twice
  for (let at = 0; at < data.length; at += WRITE_CHUNK) await writable.write(exactBytes(data.subarray(at, at + WRITE_CHUNK)))
  await writable.close()
}

// Writes what git changed, and updates the mount to match when it stays open. The order of the
// writes does not matter: git is done, and the page sees them together.
async function writeBack(mount: Mount, changes: Changes, keep: boolean): Promise<{ changed: string[]; removed: string[] }> {
  const copies = new Map<string, Uint8Array>()
  for (const { from } of changes.writes) {
    const entry = from === undefined ? undefined : mount.files.get(from)
    if (!entry || copies.has(from!)) continue
    const data = new Uint8Array(entry.file.size)
    entry.file.read(data, 0)
    copies.set(from!, data)
  }
  if (!keep) close(mount)
  const folders = new Map<string, Promise<FileSystemDirectoryHandle>>()
  const folder = (path: string): Promise<FileSystemDirectoryHandle> => {
    let found = folders.get(path)
    if (!found) {
      const slash = path.lastIndexOf('/')
      found = path ? folder(path.slice(0, Math.max(slash, 0))).then((parent) => parent.getDirectoryHandle(path.slice(slash + 1), { create: true })) : directory(mount.source, mount.path, true)
      found.catch(() => folders.delete(path))
      folders.set(path, found)
    }
    return found
  }
  const parentOf = (path: string) => folder(path.slice(0, Math.max(path.lastIndexOf('/'), 0)))
  for (const path of changes.removed) {
    forget(mount, path)
    await (await parentOf(path)).removeEntry(split(path).pop()!, { recursive: true }).catch(() => {})
    for (const cached of folders.keys()) if (cached === path || cached.startsWith(`${path}/`)) folders.delete(cached)
  }
  await inBatches(changes.dirs, WRITE_CONCURRENCY, async (path) => {
    await folder(path)
    mount.dirs.add(path)
  })
  await inBatches(changes.writes, WRITE_CONCURRENCY, async (write) => {
    const data = write.data ?? copies.get(write.from!)!
    mount.files.get(write.path)?.sync?.close()
    mount.files.delete(write.path)
    const handle = await (await parentOf(write.path)).getFileHandle(split(write.path).pop()!, { create: true })
    await writeFile(handle, data)
    if (keep) mount.files.set(write.path, await openFile(write.path, handle, mount.source.disk))
  })
  const removed = changes.removed.map((p) => fullPath(mount, p))
  return { changed: [...removed, ...[...changes.dirs, ...changes.writes.map((w) => w.path)].map((p) => fullPath(mount, p))], removed }
}

// Output is passed on as it comes, so progress shows while git runs
function stream(type: 'out' | 'err') {
  const bytes = new Uint8Array(4096)
  let length = 0
  const flush = () => {
    if (length) postMessage({ type, data: bytes.slice(0, length) } satisfies WorkerMessage)
    length = 0
  }
  const push = (byte: number) => {
    bytes[length++] = byte
    if (byte === 10 || byte === 13 || length === bytes.length) flush()
  }
  return { push, flush }
}

async function run(request: RunRequest): Promise<void> {
  const git = await loadHost(request.runtime)
  const mounts = await mountsFor(request)
  const kept = session?.mounts === mounts
  const out = stream('out')
  const err = stream('err')
  let result: ReturnType<GitHost['run']>
  try {
    result = git.run({
      args: request.args,
      input: request.input,
      env: { ...request.env, HOME, ...(request.tty ? { TERM: 'xterm-256color' } : {}) },
      tty: request.tty,
      columns: request.columns,
      cwd: request.cwd,
      mounts: mounts.map((m) => ({ root: m.memfs, dirs: [...m.dirs], files: [...m.files.values()].map((e) => e.file) })),
      stdout: out.push,
      stderr: err.push,
      moduleOptions: { frcCorsProxy: request.proxy, frcAuth: (url) => authFor(request.auth, url) }
    })
  } catch (e) {
    if (kept) closeSession()
    else for (const mount of mounts) close(mount)
    throw e
  } finally {
    out.flush()
    err.flush()
  }
  const changed: string[] = []
  const removed: string[] = []
  try {
    for (const [i, mount] of mounts.entries()) {
      const written = await writeBack(mount, result.changes[i], kept)
      changed.push(...written.changed)
      removed.push(...written.removed)
    }
  } catch (e) {
    closeSession()
    throw e
  }
  postMessage({ type: 'done', status: result.status, changed, removed } satisfies WorkerMessage)
}

self.onmessage = (event: MessageEvent<RunRequest | { type: 'release'; paths?: string[] }>) => {
  const m = event.data
  if (m.type === 'release') {
    postMessage({ type: 'released', held: release(m.paths) } satisfies WorkerMessage)
    return
  }
  run(m).catch((e: unknown) => postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e), stack: e instanceof Error ? e.stack : undefined } satisfies WorkerMessage))
}
