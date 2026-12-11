// Checks the repo rules a machine can check. Prints each violation as file:line and exits 1 when there is one.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
const BINARY = /\.(png|jpe?g|gif|ico|jar|wasm|zip|gz|tgz|woff2?|ttf|mp3|pack|wpilog)$/i
// Upstream sources and generated files, whose text this repo does not write
const UPSTREAM = /(^|\/)patches\/|^pnpm-lock\.yaml$/

const problems = []
const report = (file, line, rule, text) => problems.push(`${file}:${line}: ${rule}: ${text.trim().slice(0, 120)}`)
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')

const DASH = /[\u2013\u2014]/
const HISTORY = /\b(used\x20to\x20be|was\x20changed\x20to|before\x20this\x20change)\b/i
const BROWSER_INSTALL = /playwright(-core)?\s+install/

for (const file of files) {
  if (BINARY.test(file) || UPSTREAM.test(file) || !fs.existsSync(path.join(root, file))) continue
  const lines = read(file).split('\n')
  lines.forEach((text, i) => {
    if (DASH.test(text)) report(file, i + 1, 'en or em dash, use a period or a comma', text)
    if (HISTORY.test(text)) report(file, i + 1, 'describes history, say what the code does now', text)
    // CI installs the browser; tests and scripts use the one already installed
    if (BROWSER_INSTALL.test(text) && !file.startsWith('.github/workflows/') && !file.endsWith('.md')) {
      report(file, i + 1, 'downloads a browser, use the installed Chromium', text)
    }
  })
}

// Relative links in Markdown must point at a file that exists
for (const file of files.filter((f) => f.endsWith('.md') && !UPSTREAM.test(f))) {
  let fenced = false
  read(file).split('\n').forEach((text, i) => {
    if (/^\s*(```|~~~)/.test(text)) fenced = !fenced
    if (fenced) return
    for (const [, target] of text.replace(/`[^`]*`/g, '').matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      if (/^([a-z][a-z0-9+.-]*:|#)/i.test(target)) continue
      const rel = decodeURIComponent(target.replace(/[#?].*$/, ''))
      if (!fs.existsSync(path.resolve(root, path.dirname(file), rel))) report(file, i + 1, `broken link to ${target}`, text)
    }
  })
}

// These builds run `git apply` inside this repository's work tree, where git skips a patch with git headers
// (diff --git, index) without an error
for (const file of files.filter((f) => /^packages\/(wpigui-tools|git-wasm)\/patches\//.test(f))) {
  read(file).split('\n').forEach((text, i) => {
    if (/^(diff --git |index [0-9a-f]+\.\.[0-9a-f]+)/.test(text)) report(file, i + 1, 'git header in a patch, use plain unified format', text)
  })
}

// Branch protection requires the job named ci; a renamed job never reports and blocks every merge
if (!/^ {2}ci:\s*$/m.test(read('.github/workflows/ci.yml'))) report('.github/workflows/ci.yml', 1, 'the required job ci is missing', '')

for (const p of problems) console.log(p)
if (problems.length) {
  console.log(`${problems.length} problem${problems.length === 1 ? '' : 's'}`)
  process.exit(1)
}
