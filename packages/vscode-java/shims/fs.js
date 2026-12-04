// The parts of node:fs that the Java extensions use, over four places:
// - the extension's own folder: read-only, served by the site with its file list known up front
// - java-web's /jdk, which only has the files that a JDK check looks at
// - storage folders (the extensions' global and workspace storage, /tmp): in memory, so the synchronous calls work
// - everything else: the workbench file system, which has no synchronous calls
import { Buffer } from 'buffer'
import { Readable, Writable } from 'readable-stream'
import * as vscode from 'vscode'

const JDK_FILES = {
  '/jdk/bin/java': '',
  '/jdk/bin/javac': '',
  '/jdk/lib/jrt-fs.jar': '',
  '/jdk/release': 'JAVA_VERSION="25"\nIMPLEMENTOR="Eclipse Adoptium"\nOS_ARCH="x86_64"\nOS_NAME="Linux"\n'
}
const JDK_DIRS = new Set(['/jdk', '/jdk/bin', '/jdk/lib'])

let extension = { root: '/extension/', base: '', files: new Set(), dirs: new Set() }
let memoryRoots = ['/tmp']
const memory = { files: new Map(), dirs: new Set(['/']) }

// Serves `root` (the extension path) from `base`, a URL ending with a slash, with `files` relative to it
export function mount(root, base, files) {
  const dirs = new Set()
  for (const file of files) for (let i = file.indexOf('/'); i > 0; i = file.indexOf('/', i + 1)) dirs.add(file.slice(0, i))
  extension = { root: root.replace(/\/?$/, '/'), base, files: new Set(files), dirs }
}

// Keeps these folders in memory
export function mountMemory(roots) {
  memoryRoots = ['/tmp', ...roots.filter(Boolean).map(normalize)]
  // Their parents exist too: ensureDir climbs to the first folder that does
  for (const root of memoryRoots) ensureMemoryDir(root)
}

export function extensionFiles() {
  return [...extension.files].map((file) => extension.root + file)
}

export function memoryPaths() {
  return [...memory.files.keys(), ...memory.dirs]
}

function normalize(path) {
  const parts = []
  for (const part of String(path).split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return `/${parts.join('/')}`
}

const within = (path, root) => path === root || path.startsWith(`${root}/`)
const inExtension = (path) => within(normalize(path), extension.root.slice(0, -1))
const relative = (path) => normalize(path).slice(extension.root.length)
const inJdk = (path) => within(normalize(path), '/jdk')
const inMemory = (path) => memoryRoots.some((root) => within(normalize(path), root)) || memory.dirs.has(normalize(path))

function nodeError(code, path, message = code) {
  return Object.assign(new Error(`${code}: ${message}, '${path}'`), { code, path: String(path) })
}

function toNodeError(error, path) {
  if (error?.code && typeof error.code === 'string' && error.code.startsWith('E')) return error
  const code =
    error instanceof vscode.FileSystemError
      ? { FileNotFound: 'ENOENT', FileExists: 'EEXIST', FileNotADirectory: 'ENOTDIR', FileIsADirectory: 'EISDIR', NoPermissions: 'EACCES' }[error.code] ?? 'EIO'
      : 'EIO'
  return nodeError(code, path, error?.message)
}

const uri = (path) => vscode.Uri.file(String(path))
const wrap = (path, work) => Promise.resolve().then(work).catch((error) => Promise.reject(toNodeError(error, path)))
const encode = (data, options) => (typeof data === 'string' ? Buffer.from(data, typeof options === 'string' ? options : options?.encoding ?? 'utf8') : data)

export class Stats {
  constructor(type, size = 0, mtime = 0) {
    this.type = type
    this.size = size
    this.mtimeMs = mtime
    this.ctimeMs = mtime
    this.mtime = new Date(mtime)
    this.ctime = new Date(mtime)
    this.mode = type & vscode.FileType.Directory ? 0o40755 : 0o100755
  }
  isDirectory() {
    return !!(this.type & vscode.FileType.Directory)
  }
  isFile() {
    return !!(this.type & vscode.FileType.File)
  }
  isSymbolicLink() {
    return false
  }
}

const directory = () => new Stats(vscode.FileType.Directory)

function extensionStat(path) {
  const rel = relative(path)
  if (rel === '' || extension.dirs.has(rel)) return directory()
  if (extension.files.has(rel)) return new Stats(vscode.FileType.File)
  throw nodeError('ENOENT', path, 'no such file or directory')
}

function jdkStat(path) {
  const p = normalize(path)
  if (JDK_DIRS.has(p)) return directory()
  if (p in JDK_FILES) return new Stats(vscode.FileType.File, JDK_FILES[p].length)
  throw nodeError('ENOENT', path, 'no such file or directory')
}

function memoryStat(path) {
  const p = normalize(path)
  const file = memory.files.get(p)
  if (file) return new Stats(vscode.FileType.File, file.length, Date.now())
  if (memory.dirs.has(p)) return directory()
  throw nodeError('ENOENT', path, 'no such file or directory')
}

function names(path, entries) {
  const prefix = `${normalize(path).replace(/\/$/, '')}/`
  const found = new Set()
  for (const entry of entries) if (entry.startsWith(prefix) && entry.length > prefix.length) found.add(entry.slice(prefix.length).split('/')[0])
  return [...found].sort()
}

function extensionList(path) {
  extensionStat(path)
  const rel = relative(path)
  const prefix = rel ? `${rel}/` : ''
  return names(`/${prefix}`, [...extension.files, ...extension.dirs].map((entry) => `/${entry}`))
}

const readOnly = (path) => Promise.reject(nodeError('EROFS', path, 'read-only file system'))

const decode = (bytes, options) => {
  const encoding = typeof options === 'string' ? options : options?.encoding
  return encoding ? Buffer.from(bytes).toString(encoding) : Buffer.from(bytes)
}

async function readBytes(path) {
  if (inExtension(path)) {
    extensionStat(path)
    const res = await fetch(new URL(relative(path), extension.base))
    if (!res.ok) throw nodeError('EIO', path, `HTTP ${res.status}`)
    return new Uint8Array(await res.arrayBuffer())
  }
  if (inJdk(path)) {
    jdkStat(path)
    return Buffer.from(JDK_FILES[normalize(path)])
  }
  if (inMemory(path)) {
    memoryStat(path)
    const file = memory.files.get(normalize(path))
    if (!file) throw nodeError('EISDIR', path, 'illegal operation on a directory')
    return file
  }
  return vscode.workspace.fs.readFile(uri(path))
}

// The few synchronous reads of the extension's own small files (package.json, config.ini). Synchronous XHR
// is the only way to read the site from a synchronous call; the extension host runs in the page.
function readExtensionSync(path) {
  extensionStat(path)
  const request = new XMLHttpRequest()
  request.open('GET', new URL(relative(path), extension.base), false)
  request.overrideMimeType('text/plain; charset=x-user-defined')
  request.send()
  if (request.status !== 200) throw nodeError('EIO', path, `HTTP ${request.status}`)
  return Buffer.from(Uint8Array.from(request.responseText, (c) => c.charCodeAt(0)))
}

function ensureMemoryDir(path) {
  let dir = ''
  for (const part of normalize(path).split('/').filter(Boolean)) {
    dir += `/${part}`
    memory.dirs.add(dir)
  }
}

function writeMemory(path, data) {
  const p = normalize(path)
  ensureMemoryDir(p.slice(0, p.lastIndexOf('/')) || '/')
  memory.files.set(p, Buffer.from(data))
}

function removeMemory(path) {
  const p = normalize(path)
  for (const file of [...memory.files.keys()]) if (within(file, p)) memory.files.delete(file)
  for (const dir of [...memory.dirs]) if (within(dir, p) && dir !== '/') memory.dirs.delete(dir)
}

function statSync(path) {
  if (normalize(path) === '/') return directory()
  if (inExtension(path)) return extensionStat(path)
  if (inJdk(path)) return jdkStat(path)
  if (inMemory(path)) return memoryStat(path)
  throw nodeError('ENOSYS', path, 'synchronous access to workspace files is not available in the browser')
}

const writable = (path, work) => (inExtension(path) || inJdk(path) ? readOnly(path) : wrap(path, work))

export const promises = {
  readFile: (path, options) => wrap(path, async () => decode(await readBytes(path), options)),
  writeFile: (path, data, options) =>
    writable(path, async () => {
      if (inMemory(path)) writeMemory(path, encode(data, options))
      else await vscode.workspace.fs.writeFile(uri(path), encode(data, options))
    }),
  copyFile: (from, to) => wrap(from, async () => promises.writeFile(to, await readBytes(from))),
  stat: (path) =>
    wrap(path, async () => {
      if (inExtension(path) || inJdk(path) || inMemory(path)) return statSync(path)
      const stat = await vscode.workspace.fs.stat(uri(path))
      return new Stats(stat.type, stat.size, stat.mtime)
    }),
  lstat: (path) => promises.stat(path),
  readdir: (path) =>
    wrap(path, async () => {
      if (inExtension(path)) return extensionList(path)
      if (inJdk(path)) return names(path, [...JDK_DIRS, ...Object.keys(JDK_FILES)])
      if (inMemory(path)) return names(path, memoryPaths())
      return (await vscode.workspace.fs.readDirectory(uri(path))).map(([name]) => name)
    }),
  mkdir: (path) =>
    writable(path, async () => {
      if (inMemory(path)) ensureMemoryDir(path)
      else await vscode.workspace.fs.createDirectory(uri(path))
    }),
  unlink: (path) =>
    writable(path, async () => {
      if (inMemory(path)) removeMemory(path)
      else await vscode.workspace.fs.delete(uri(path))
    }),
  rm: (path, options) =>
    writable(path, async () => {
      if (inMemory(path)) removeMemory(path)
      else await vscode.workspace.fs.delete(uri(path), { recursive: !!options?.recursive })
    }),
  rename: (from, to) => wrap(from, async () => vscode.workspace.fs.rename(uri(from), uri(to), { overwrite: true })),
  chmod: async () => undefined
}

const callback =
  (operation) =>
  (...args) => {
    const done = args.pop()
    operation(...args).then(
      (result) => done(null, result),
      (error) => done(error)
    )
  }

export const readFile = callback(promises.readFile)
export const writeFile = callback(promises.writeFile)
export const copyFile = callback(promises.copyFile)
export const stat = callback(promises.stat)
export const lstat = callback(promises.lstat)
export const readdir = callback(promises.readdir)
export const mkdir = callback(promises.mkdir)
export const unlink = callback(promises.unlink)
export const rename = callback(promises.rename)
export const chmod = callback(promises.chmod)

export function exists(path, done) {
  promises.stat(path).then(
    () => done(true),
    () => done(false)
  )
}
exists[Symbol.for('nodejs.util.promisify.custom')] = (path) =>
  promises.stat(path).then(
    () => true,
    () => false
  )

export function existsSync(path) {
  try {
    statSync(path)
    return true
  } catch {
    return false
  }
}

export const lstatSync = statSync
export { statSync }

export function readFileSync(path, options) {
  const p = normalize(path)
  if (inExtension(p)) return decode(readExtensionSync(p), options)
  if (inJdk(p)) return decode(Buffer.from(JDK_FILES[p] ?? (jdkStat(p), '')), options)
  if (!inMemory(p)) throw nodeError('ENOSYS', path, 'synchronous reads of workspace files are not available in the browser')
  memoryStat(p)
  const file = memory.files.get(p)
  if (!file) throw nodeError('EISDIR', path, 'illegal operation on a directory')
  return decode(file, options)
}

function memoryOnly(path, work) {
  if (!inMemory(path)) throw nodeError(inExtension(path) || inJdk(path) ? 'EROFS' : 'ENOSYS', path, 'cannot be changed synchronously in the browser')
  return work()
}

export const writeFileSync = (path, data, options) => memoryOnly(path, () => writeMemory(path, encode(data, options)))
export const mkdirSync = (path) => memoryOnly(path, () => ensureMemoryDir(path))
export const unlinkSync = (path) => memoryOnly(path, () => removeMemory(path))
export const rmdirSync = unlinkSync
export const rmSync = unlinkSync
export const copyFileSync = (from, to) => memoryOnly(to, () => writeMemory(to, readFileSync(from)))
export const readdirSync = (path) => {
  const p = normalize(path)
  if (inExtension(p)) return extensionList(p)
  if (inJdk(p)) return names(p, [...JDK_DIRS, ...Object.keys(JDK_FILES)])
  return memoryOnly(p, () => {
    memoryStat(p)
    return names(p, memoryPaths())
  })
}
export const openSync = (path, flags = 'r') => memoryOnly(path, () => (String(flags).startsWith('w') && writeMemory(path, new Uint8Array(0)), path))
export const closeSync = () => undefined

export function createReadStream(path, options) {
  const stream = new Readable({ read() {} })
  promises.readFile(path, options).then(
    (data) => {
      stream.push(data)
      stream.push(null)
    },
    (error) => stream.destroy(error)
  )
  return stream
}

export function createWriteStream(path) {
  const chunks = []
  return new Writable({
    write(chunk, _encoding, next) {
      chunks.push(Buffer.from(chunk))
      next()
    },
    final(done) {
      promises.writeFile(path, Buffer.concat(chunks)).then(() => done(), done)
    }
  })
}

export const constants = { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1 }

export default {
  promises,
  readFile,
  writeFile,
  copyFile,
  stat,
  lstat,
  readdir,
  mkdir,
  unlink,
  rename,
  chmod,
  exists,
  existsSync,
  statSync,
  lstatSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  unlinkSync,
  rmdirSync,
  rmSync,
  copyFileSync,
  readdirSync,
  openSync,
  closeSync,
  createReadStream,
  createWriteStream,
  constants,
  Stats
}
