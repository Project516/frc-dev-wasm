// The files a coreutils command can touch, copied out of the workspace as the entries of its snapshot
import { inBatches } from '../../pool.ts'
import type { Files, Stat } from './files.ts'
import { dirname, join, resolvePath } from './paths.ts'
import type { Entry } from './wasi.ts'

// Commands that never read file contents, so files are loaded as name and size only
const METADATA_ONLY = new Set(['ls', 'rm', 'rmdir', 'mkdir', 'touch', 'unlink'])
// Commands that read neither the size nor the time of the files they list
const WITHOUT_STATS = new Set(['rm', 'rmdir', 'mkdir', 'touch', 'unlink'])
// ls options that change only which names show up, and how
const LS_NAME_FLAGS = new Set('1aAbBCdFLmpqQrRvxX')
const LS_NAME_LONG = /^--(all|almost-all|directory|reverse|recursive|classify|literal|quote-name|escape|group-directories-first|color(=.*)?|sort=(none|name|version|extension)|format=(single-column|across|commas|vertical)|ignore=.*|hide=.*|width=.*)$/
const RECURSIVE_FLAGS: Record<string, string> = { ls: 'R', rm: 'rR', cp: 'rRa' }
const MAX_FILES = 20_000
const MAX_BYTES = 64 * 1024 * 1024
const CONCURRENCY = 16

interface Root {
  path: string
  // self: the path alone. children: a directory and what it lists. tree: everything below it.
  mode: 'self' | 'children' | 'tree'
  stat?: Stat
}

const isRecursive = (command: string, args: string[]) => {
  const letters = RECURSIVE_FLAGS[command]
  if (!letters) return false
  return args.some((a) => (a.startsWith('--') ? a === '--recursive' : /^-[a-zA-Z]+$/.test(a) && [...letters].some((l) => a.includes(l))))
}

// Whether the command can read the size or time of the files in a folder it lists. Unknown flags say yes.
export function needsStats(command: string, args: string[]): boolean {
  if (WITHOUT_STATS.has(command)) return false
  if (command !== 'ls') return true
  return args.some((a) => (a === '--' || !a.startsWith('-') ? false : a.startsWith('--') ? !LS_NAME_LONG.test(a) : ![...a.slice(1)].every((l) => LS_NAME_FLAGS.has(l))))
}

async function nearestDirectory(files: Files, path: string): Promise<{ path: string; stat?: Stat }> {
  for (let p = dirname(path); ; p = dirname(p)) {
    const stat = await files.stat(p)
    if (stat?.dir || p === '/') return { path: p, stat }
  }
}

// The paths a command can touch: its operands, where an operand that does not exist is a file to
// create, and the working directory.
async function planRoots(files: Files, command: string, args: string[], cwd: string): Promise<Root[]> {
  const operands = args.flatMap((a) => (a.startsWith('--') ? a.split('=').slice(1) : a.startsWith('-') ? [] : [a])).filter(Boolean)
  const recursive = isRecursive(command, args)
  const paths = [cwd, ...operands.map((operand) => resolvePath(cwd, operand))]
  const stats: Array<Stat | undefined> = []
  await inBatches(
    paths.map((_, i) => i),
    CONCURRENCY,
    async (i) => {
      stats[i] = await files.stat(paths[i])
    }
  )
  const roots: Root[] = [{ path: cwd, mode: 'self', stat: stats[0] }]
  let existing = 0
  for (const [i, path] of paths.entries()) {
    if (i === 0) continue
    const stat = stats[i]
    if (!stat) roots.push({ mode: 'self', ...(await nearestDirectory(files, path)) })
    else {
      existing++
      roots.push({ path, mode: stat.dir ? (recursive ? 'tree' : 'children') : 'self', stat })
    }
  }
  if (command === 'ls' && existing === 0) roots.push({ path: cwd, mode: recursive ? 'tree' : 'children', stat: stats[0] })
  return roots
}

async function collect(files: Files, roots: Root[], withContent: boolean, withStats: boolean): Promise<Entry[]> {
  const entries = new Map<string, Entry>()
  let bytes = 0

  const addDir = (path: string, mtime = Date.now()) => {
    if (!entries.has(path)) entries.set(path, { path, dir: true, size: 0, mtime })
  }
  const addFile = async (path: string, size: number, mtime: number, content: boolean) => {
    if (entries.size >= MAX_FILES) throw new Error(`too many files to load (over ${MAX_FILES}); use a narrower path`)
    const data = content ? await files.read(path) : undefined
    bytes += data?.length ?? 0
    if (bytes > MAX_BYTES) throw new Error(`more than ${MAX_BYTES / 1024 / 1024} MiB of files to load; use a narrower path`)
    entries.set(path, { path, dir: false, size: data?.length ?? size, mtime, data })
  }
  const children = async (path: string) => {
    const listed = await files.list(path)
    const found: Array<{ path: string; dir: boolean; size: number; mtime: number | undefined }> = []
    await inBatches(listed, CONCURRENCY, async ([name, dir]) => {
      const child = join(path, name)
      if (!withStats) return void found.push({ path: child, dir, size: 0, mtime: undefined })
      const stat = await files.stat(child)
      if (stat) found.push({ path: child, dir, size: stat.size, mtime: stat.mtime })
    })
    return found
  }
  const walk = async (path: string) => {
    addDir(path)
    const found = await children(path)
    await inBatches(
      found.filter((c) => !c.dir),
      CONCURRENCY,
      (c) => addFile(c.path, c.size, c.mtime ?? 0, withContent)
    )
    for (const c of found.filter((f) => f.dir)) await walk(c.path)
  }

  for (const root of roots) {
    for (let p = dirname(root.path); ; p = dirname(p)) {
      addDir(p)
      if (p === '/') break
    }
    const stat = root.stat
    if (!stat) continue
    if (!stat.dir) {
      await addFile(root.path, stat.size, stat.mtime, withContent)
    } else if (root.mode === 'tree') {
      await walk(root.path)
    } else {
      addDir(root.path, stat.mtime)
      if (root.mode === 'children') {
        for (const c of await children(root.path)) {
          if (c.dir) addDir(c.path, c.mtime)
          else if (!entries.has(c.path)) await addFile(c.path, c.size, c.mtime ?? 0, false)
        }
      }
    }
  }
  return [...entries.values()]
}

export async function snapshot(files: Files, command: string, args: string[], cwd: string): Promise<Entry[]> {
  const roots = await planRoots(files, command, args, cwd)
  return collect(files, roots, !METADATA_ONLY.has(command), needsStats(command, args))
}
