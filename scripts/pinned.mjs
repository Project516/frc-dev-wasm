// The pinned downloads of the extension builds
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

// A repository at `commit` with only `paths` checked out
export function checkout(dir, url, commit, paths) {
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'inherit' })
  const head = fs.existsSync(path.join(dir, '.git')) ? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim() : ''
  if (head !== commit) {
    fs.rmSync(dir, { recursive: true, force: true })
    fs.mkdirSync(dir, { recursive: true })
    git('init', '-q')
    git('remote', 'add', 'origin', url)
    git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', commit)
  }
  // Files are downloaded as the checkout needs them
  git('sparse-checkout', 'set', '--no-cone', ...paths)
  // -f drops the patches of the last build
  git('checkout', '-q', '-f', commit)
}

// The bytes of `url`, kept in `file`
export async function download(file, url, sha256) {
  if (!fs.existsSync(file)) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()))
  }
  const bytes = fs.readFileSync(file)
  const hash = createHash('sha256').update(bytes).digest('hex')
  if (hash !== sha256) throw new Error(`${file}: sha256 ${hash}, expected ${sha256}`)
  return bytes
}
