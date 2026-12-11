// Adds to src/index.js the mavenUrls and jsonUrl folders of every vendordep in the WPILib marketplace files of
// supported seasons. It never removes an entry: projects keep old vendordep files.
import fs from 'node:fs'
import path from 'node:path'
import { MAVEN_REPOSITORIES, VENDORDEP_JSON, upstream } from './src/index.js'

const OLDEST_SEASON = 2026
const MARKETPLACE = 'https://frcmaven.wpi.edu/artifactory/vendordeps/vendordep-marketplace/'
const LISTING = 'https://frcmaven.wpi.edu/artifactory/api/storage/vendordeps/vendordep-marketplace'
const SOURCE = path.join(import.meta.dirname, 'src', 'index.js')
// Multi-tenant hosts must be scoped to a repo or bucket, not the bare host root.
const SHARED_HOST_DEPTH = {
  'github.com': 2,
  'raw.githubusercontent.com': 2,
  'gitlab.com': 2,
  'bitbucket.org': 2,
  'storage.googleapis.com': 1,
  's3.amazonaws.com': 1
}

async function json(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.json()
}

// An https URL on a named host that parsing leaves unchanged, so no dot segment widens the prefix. The
// character check keeps the entry inside its quoted string in index.js.
function plain(value) {
  let url
  try {
    url = /^[\w.~:/%+-]+$/.test(value) ? new URL(value) : undefined
  } catch {}
  const named =
    url &&
    url.hostname.includes('.') &&
    !url.hostname.endsWith('.') &&
    !/^[\d.]+$/.test(url.hostname) &&
    !url.hostname.startsWith('[')
  if (named && url.protocol === 'https:' && !url.port && url.href === value) return url
  console.warn(`skipped ${value}`)
}

function scoped(folder) {
  const url = new URL(folder)
  const min = SHARED_HOST_DEPTH[url.hostname] ?? 0
  if (url.pathname.split('/').filter(Boolean).length >= min) return folder
  console.warn(`skipped broad prefix ${folder}`)
}

const marketplaces = (await json(LISTING)).children
  .map((child) => child.uri.slice(1))
  .filter((name) => name.endsWith('.json') && Number(name.slice(0, 4)) >= OLDEST_SEASON)

const vendordeps = []
for (const marketplace of marketplaces) {
  for (const entry of await json(MARKETPLACE + marketplace)) {
    try {
      vendordeps.push(await json(new URL(entry.path, MARKETPLACE).href))
    } catch (error) {
      console.warn(`skipped ${entry.path}: ${error.message}`)
    }
  }
}

const repositories = new Set()
const jsonFolders = new Set()
for (const vendordep of vendordeps) {
  for (const value of vendordep.mavenUrls ?? []) {
    const url = plain(value.endsWith('/') ? value : `${value}/`)
    const folder = url && scoped(url.href)
    if (folder && !MAVEN_REPOSITORIES.includes(folder)) repositories.add(folder)
  }
  const url = vendordep.jsonUrl && plain(vendordep.jsonUrl)
  if (url && url.pathname.endsWith('.json') && !upstream(new URL(`https://proxy/maven/${url.href.slice('https://'.length)}`), 'GET')) {
    const folder = scoped(url.href.slice(0, url.href.lastIndexOf('/') + 1))
    if (folder) jsonFolders.add(folder)
  }
}

function replaceList(source, name, entries) {
  const list = new RegExp(`(export const ${name} = \\[\\n)[\\s\\S]*?(\\n\\])`)
  if (!list.test(source)) throw new Error(`no ${name} list in ${SOURCE}`)
  const lines = [...new Set(entries)].sort().map((entry) => `  '${entry}'`)
  return source.replace(list, `$1${lines.join(',\n')}$2`)
}

let source = fs.readFileSync(SOURCE, 'utf8')
source = replaceList(source, 'MAVEN_REPOSITORIES', [...MAVEN_REPOSITORIES, ...repositories])
source = replaceList(source, 'VENDORDEP_JSON', [...VENDORDEP_JSON, ...jsonFolders])
fs.writeFileSync(SOURCE, source)

console.log(`read ${vendordeps.length} vendordeps from ${marketplaces.join(', ')}`)
for (const entry of [...repositories, ...jsonFolders]) console.log(`added ${entry}`)
