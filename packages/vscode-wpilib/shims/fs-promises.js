// fs/promises, which the extension imports from 2027 on. fs.js has what is already there.
import path from 'path-browserify'
import { promises } from './fs.js'
import { toRegExp, walk } from './glob.js'

export const { readFile, writeFile, copyFile, stat, lstat, readdir, mkdir, unlink, rename, chmod } = promises

export const access = (file) => promises.stat(file).then(() => undefined)

async function copy(source, dest, filter) {
  if (filter && !(await filter(source, dest))) return
  if ((await stat(source)).isDirectory()) {
    await mkdir(dest)
    for (const name of await readdir(source)) await copy(path.join(source, name), path.join(dest, name), filter)
  } else await copyFile(source, dest)
}

// Files and folders, with the filter option of node's cp
export const cp = (source, dest, options) => copy(source, dest, options?.filter)

// Node's glob: files under `cwd` that match, as an async iterator of relative paths, or of entries with `withFileTypes`
export async function* glob(pattern, options) {
  const re = toRegExp(pattern)
  const files = []
  await walk(options.cwd, '', files)
  for (const file of files.filter((f) => re.test(f))) {
    yield options.withFileTypes ? { name: path.basename(file), parentPath: path.join(options.cwd, path.dirname(file)), isFile: () => true } : file
  }
}

export default { readFile, writeFile, copyFile, stat, lstat, readdir, mkdir, unlink, rename, chmod, access, cp, glob }
