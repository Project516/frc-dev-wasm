// Caches of the FRC tools. The workspace (`frc-dev-wasm-files`), the workbench state and
// saved credentials are never read or deleted here.
import { WPILIB_YEARS, pruneVendorCache } from '@frc-dev-wasm/runtime'

// java-web's persistent `/files/` mount
const FILES_DB = 'java-web'
const FILES_STORE = 'files'
const CHEERPJ_DB_PREFIX = 'cjFS_'
const APP_DIR = '/frcdevwasm/'
const BUILD_OUTPUT = [`${APP_DIR}build.jar`, `${APP_DIR}vendor-out.jar`, `${APP_DIR}robot`]
const VENDOR_MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000
const RUNTIME = new URL(`${import.meta.env.BASE_URL}runtime/`, window.location.href)

export interface Removed {
  entries: number
  bytes: number
}

interface Entry {
  key: string
  bytes: number
}

// A file record holds its bytes, a directory record is the string "dir".
interface FileRecord {
  data: { byteLength: number }
}

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

async function openFiles(): Promise<IDBDatabase | undefined> {
  const databases = await indexedDB.databases()
  if (!databases.some((db) => db.name === FILES_DB)) return undefined
  return request(indexedDB.open(FILES_DB))
}

// Entries under the app folder. Everything else in the mount is left alone.
async function listEntries(db: IDBDatabase): Promise<Entry[]> {
  const store = db.transaction(FILES_STORE).objectStore(FILES_STORE)
  const range = IDBKeyRange.bound(APP_DIR, `${APP_DIR}\uffff`)
  const entries: Entry[] = []
  await new Promise<void>((resolve, reject) => {
    const cursor = store.openCursor(range)
    cursor.onerror = () => reject(cursor.error)
    cursor.onsuccess = () => {
      const row = cursor.result
      if (!row) return resolve()
      const value = row.value as FileRecord | 'dir'
      entries.push({ key: String(row.key), bytes: value === 'dir' ? 0 : value.data.byteLength })
      row.continue()
    }
  })
  return entries
}

async function removeEntries(db: IDBDatabase, entries: Entry[]): Promise<Removed> {
  if (entries.length === 0) return { entries: 0, bytes: 0 }
  const tx = db.transaction(FILES_STORE, 'readwrite')
  const store = tx.objectStore(FILES_STORE)
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
  for (const { key } of entries) store.delete(key)
  await done
  return { entries: entries.length, bytes: entries.reduce((sum, e) => sum + e.bytes, 0) }
}

const isUnder = (key: string, path: string) => key === path || key.startsWith(`${path}/`)

// Safe to run at any time: removes only what is stale. The next build recreates build output.
export async function cleanStaleCaches({ hasRobotProject }: { hasRobotProject: boolean }): Promise<Removed> {
  const [files, vendor, cheerpj] = await Promise.all([
    cleanStaleFiles(hasRobotProject),
    cleanStaleVendorJars().catch(() => ({ entries: 0, bytes: 0 })),
    deleteCheerpjFiles().catch(() => ({ entries: 0, bytes: 0 }))
  ])
  return { entries: files.entries + vendor.entries + cheerpj.entries, bytes: files.bytes + vendor.bytes + cheerpj.bytes }
}

// CheerpJ's databases, left by earlier versions of the site. Nothing reads them.
async function deleteCheerpjFiles(): Promise<Removed> {
  const names = (await indexedDB.databases()).map((db) => db.name).filter((name) => name?.startsWith(CHEERPJ_DB_PREFIX))
  // A tab of an earlier version can hold one open, which blocks the delete until that tab closes
  await Promise.all(
    names.map(
      (name) =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.deleteDatabase(name!)
          req.onsuccess = req.onblocked = () => resolve()
          req.onerror = () => reject(req.error)
        })
    )
  )
  return { entries: names.length, bytes: 0 }
}

// Transformed vendor jars from an older transform, and the ones no project has used for a long time.
// Each season has its transform version. One the site does not serve (404) has no use for its jars.
async function cleanStaleVendorJars(): Promise<Removed> {
  const versions: string[] = []
  for (const year of WPILIB_YEARS) {
    const response = await fetch(new URL(`${year}/vendor/transform.json`, RUNTIME))
    if (response.status === 404) continue
    if (!response.ok) return { entries: 0, bytes: 0 }
    versions.push(((await response.json()) as { version: string }).version)
  }
  return pruneVendorCache(versions, VENDOR_MAX_AGE_MS)
}

async function cleanStaleFiles(hasRobotProject: boolean): Promise<Removed> {
  // Build output is one fixed path for all projects, so it is stale once none is left
  if (hasRobotProject) return { entries: 0, bytes: 0 }
  const db = await openFiles()
  if (!db) return { entries: 0, bytes: 0 }
  try {
    const entries = await listEntries(db)
    return await removeEntries(db, entries.filter((entry) => BUILD_OUTPUT.some((path) => isUnder(entry.key, path))))
  } finally {
    db.close()
  }
}

// Removes everything the tools cached. Cache Storage is cleared too, as it only ever holds copies.
// The browser's HTTP cache, which holds the downloaded runtime files, is not reachable from a page.
export async function clearCaches(): Promise<Removed> {
  const removed: Removed = await deleteCheerpjFiles().catch(() => ({ entries: 0, bytes: 0 }))
  const db = await openFiles()
  if (db) {
    try {
      const result = await removeEntries(db, await listEntries(db))
      removed.entries += result.entries
      removed.bytes += result.bytes
    } finally {
      db.close()
    }
  }
  for (const name of await caches.keys()) {
    if (await caches.delete(name)) removed.entries++
  }
  return removed
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
