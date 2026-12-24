// Backups of the team repositories that browser suites clone at a pinned commit, for when a repository is
// deleted or its history rewritten. Each pin has one git bundle in a private bucket.
//   node scripts/test-repos.mjs backup            uploads the bundles the bucket lacks
//   node scripts/test-repos.mjs restore <folder>  restores the repositories whose pin is gone; --all restores every one
// The suites clone from <folder> with TEST_REPOS=<folder> NODE_OPTIONS="--import <this folder>/ci-proxy.mjs".
// TEST_REPOS_R2_URL is the bucket's S3 URL, with TEST_REPOS_R2_ACCESS_KEY_ID and TEST_REPOS_R2_SECRET_ACCESS_KEY.
// restore also takes the file:// URL of a folder with bundles.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const { TEST_REPOS_R2_URL: BUCKET, TEST_REPOS_R2_ACCESS_KEY_ID: KEY = '', TEST_REPOS_R2_SECRET_ACCESS_KEY: SECRET = '' } = process.env

// Every GitHub URL in a suite, with the commit that follows it
const pins = new Map()
for (const suite of ['maven', 'teams']) {
  const source = readFileSync(new URL(`../apps/ide/tests/${suite}.mjs`, import.meta.url), 'utf8')
  const found = [...source.matchAll(/https:\/\/github\.com\/([\w.-]+\/[\w.-]+)'[^]*?'([0-9a-f]{40})'/g)]
  if (found.length === 0) throw new Error(`no pinned repository found in ${suite}.mjs`)
  for (const [, repo, sha] of found) pins.set(`${repo.replace('/', '-')}-${sha}.bundle`, { repo, sha })
}

function run(command, args, input) {
  const r = spawnSync(command, args, { input, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(`${command} ${args[0]}: ${r.stderr.trim()}`)
  return r.stdout
}
const bucket = (name, ...args) => {
  if (!BUCKET) throw new Error('TEST_REPOS_R2_URL is not set')
  // The key goes through standard input, since other processes can read arguments
  try {
    return run('curl', ['-sSf', '--retry', '3', '-K', '-', '--aws-sigv4', 'aws:amz:auto:s3', ...args, `${BUCKET}/${name}`], `user = "${KEY}:${SECRET}"\n`)
  } catch (error) {
    // CI logs are public, and curl names the host, which has the account's ID
    throw new Error(error.message.replaceAll(new URL(BUCKET).host, '<bucket>'))
  }
}
// The suites clone the default branch and then check out the pin, so the branch must contain it
function clone(from, to, sha, ...args) {
  run('git', ['clone', '-q', '--bare', ...args, from, to])
  try {
    run('git', ['-C', to, 'merge-base', '--is-ancestor', sha, 'HEAD'])
  } catch (error) {
    // The proxy would serve what stays here
    rmSync(to, { recursive: true, force: true })
    throw error
  }
}

const [command, folder] = process.argv.slice(2)
if (command !== 'backup' && !(command === 'restore' && folder)) {
  console.error('usage: node scripts/test-repos.mjs backup | restore <folder> [--all]')
  process.exit(2)
}
const scratch = mkdtempSync(join(tmpdir(), 'test-repos-'))
try {
  const stored = command === 'backup' ? bucket('?list-type=2') : ''
  for (const [name, { repo, sha }] of pins) {
    const work = join(scratch, name)
    const file = `${work}.download`
    const github = `https://github.com/${repo}`
    try {
      if (command === 'backup') {
        if (stored.includes(`<Key>${name}</Key>`)) {
          console.log(`${repo}: already backed up`)
          continue
        }
        clone(github, work, sha)
        run('git', ['-C', work, 'bundle', 'create', '-q', file, 'HEAD', '--branches', '--tags'])
        bucket(name, '-T', file)
        console.log(`${repo}: backed up at ${sha}`)
        continue
      }
      const target = resolve(folder, repo)
      if (existsSync(target)) throw new Error(`${target} exists`)
      if (!process.argv.includes('--all')) {
        try {
          clone(github, work, sha, '--filter=tree:0')
          console.log(`${repo}: GitHub has the pin`)
          continue
        } catch (error) {
          console.log(`::warning::${repo} did not give ${sha} on its default branch, using the backup: ${error.message.split('\n').pop()}`)
        }
      }
      bucket(name, '-o', file)
      clone(file, target, sha)
      console.log(`${repo}: restored at ${sha}`)
    } catch (error) {
      console.error(`${repo}: ${error.message}`)
      process.exitCode = 1
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
