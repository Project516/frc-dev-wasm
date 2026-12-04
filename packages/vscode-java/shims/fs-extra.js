// The functions of fs-extra that the Java extensions use, over the fs shim. Like fs-extra's, they return a
// promise unless the last argument is a callback.
import path from 'path-browserify'
import * as fs from './fs.js'

const universal =
  (operation) =>
  (...args) => {
    const done = typeof args.at(-1) === 'function' ? args.pop() : undefined
    const result = operation(...args)
    return done ? result.then((value) => done(null, value), done) : result
  }

export const pathExists = universal((file) => fs.promises.stat(file).then(() => true, () => false))
export const pathExistsSync = fs.existsSync
export const ensureDir = universal((dir) => fs.promises.mkdir(dir))
export const mkdirs = ensureDir
export const ensureFile = universal(async (file) => {
  if (!(await pathExists(file))) await fs.promises.writeFile(file, '')
})
export const createFile = ensureFile
export const readFile = universal(fs.promises.readFile)
export const writeFile = universal(fs.promises.writeFile)
export const readdir = universal(fs.promises.readdir)
export const stat = universal(fs.promises.stat)
export const lstat = universal(fs.promises.lstat)
export const remove = universal((file) => fs.promises.rm(file, { recursive: true }))
export const copy = universal(async function copyTree(source, target, options) {
  if (options?.filter && !(await options.filter(source, target))) return
  if ((await fs.promises.stat(source)).isDirectory()) {
    await fs.promises.mkdir(target)
    for (const name of await fs.promises.readdir(source)) await copyTree(path.join(source, name), path.join(target, name), options)
  } else await fs.promises.copyFile(source, target)
})
export const ensureDirSync = fs.mkdirSync
export const removeSync = fs.rmSync
export const readJSONSync = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
export const { existsSync, readdirSync, readFileSync, statSync, lstatSync, mkdirSync, unlinkSync, rmdirSync, writeFileSync, copyFileSync, openSync, closeSync } = fs
export default {
  pathExists,
  pathExistsSync,
  ensureDir,
  ensureDirSync,
  mkdirs,
  ensureFile,
  createFile,
  readFile,
  writeFile,
  readdir,
  stat,
  lstat,
  remove,
  removeSync,
  copy,
  readJSONSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  lstatSync,
  mkdirSync,
  unlinkSync,
  rmdirSync,
  writeFileSync,
  copyFileSync,
  openSync,
  closeSync
}
