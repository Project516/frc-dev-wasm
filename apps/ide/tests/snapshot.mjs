// The snapshot of a coreutils command, over a counting in-memory file system, without a browser.
import { snapshot, needsStats } from '../src/frc/terminal/snapshot.ts'

const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `: ${detail}`}`)
  if (!ok) failures.push(name)
}

const tree = {
  '/': ['src', 'a.txt'],
  '/ws': ['one.txt', 'two.txt', 'sub'],
  '/ws/sub': ['three.txt'],
  '/ws/one.txt': 'one',
  '/ws/two.txt': 'two!',
  '/ws/sub/three.txt': 'three'
}
const dirs = new Set(['/', '/ws', '/ws/sub'])

function counting() {
  const calls = { stat: [], read: [] }
  const files = {
    async stat(path) {
      calls.stat.push(path)
      if (dirs.has(path)) return { dir: true, size: 0, mtime: 5 }
      return path in tree ? { dir: false, size: tree[path].length, mtime: 7 } : undefined
    },
    async list(path) {
      return tree[path].map((name) => [name, dirs.has(`${path === '/' ? '' : path}/${name}`)])
    },
    async read(path) {
      calls.read.push(path)
      return new TextEncoder().encode(tree[path])
    }
  }
  return { files, calls }
}

const names = (entries) => entries.map((e) => e.path).sort().join(' ')
const childStats = (calls) => calls.stat.filter((p) => p.startsWith('/ws/')).length

for (const [args, expected] of [
  [['ls'], false],
  [['ls', '-1aF', '--color=auto'], false],
  [['ls', '-l'], true],
  [['ls', '-lh'], true],
  [['ls', '-t'], true],
  [['ls', '-S'], true],
  [['ls', '-s'], true],
  [['ls', '--sort=time'], true],
  [['ls', '--full-time'], true],
  [['ls', '-w', '80'], true],
  [['rm', 'x'], false],
  [['cat', 'x'], true],
  [['cp', '-a', 'x', 'y'], true]
]) {
  check(`${args.join(' ')} ${expected ? 'needs' : 'does not need'} stats`, needsStats(args[0], args.slice(1)) === expected)
}

{
  const { files, calls } = counting()
  const entries = await snapshot(files, 'ls', [], '/ws')
  check('plain ls lists the folder', names(entries).includes('/ws/one.txt') && names(entries).includes('/ws/sub'), names(entries))
  check('plain ls stats no child', childStats(calls) === 0, calls.stat.join(' '))
}
{
  const { files, calls } = counting()
  const entries = await snapshot(files, 'ls', ['-l'], '/ws')
  const two = entries.find((e) => e.path === '/ws/two.txt')
  check('ls -l stats the children and keeps their size and time', childStats(calls) === 3 && two?.size === 4 && two?.mtime === 7, `${childStats(calls)} ${JSON.stringify(two)}`)
}
{
  const { files, calls } = counting()
  await snapshot(files, 'ls', ['-l', 'sub', 'one.txt'], '/ws')
  const once = (path) => calls.stat.filter((p) => p === path).length
  check('an operand is statted once for the plan and the snapshot', once('/ws/one.txt') === 1 && once('/ws/sub') === 1 && once('/ws') === 1, calls.stat.join(' '))
}
{
  const { files, calls } = counting()
  const entries = await snapshot(files, 'cat', ['one.txt', 'missing.txt'], '/ws')
  check('cat reads the operand and finds the folder of one that is missing', calls.read.join() === '/ws/one.txt' && names(entries).includes('/ws/one.txt'), calls.read.join())
}

if (failures.length) {
  console.error(`failed: ${failures.join(', ')}`)
  process.exit(1)
}
