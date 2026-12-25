// What the node:fs shims of the browser extensions share
import { Buffer } from 'buffer'
import { Writable } from 'readable-stream'
import * as vscode from 'vscode'

export function nodeError(code, path, message = code) {
  return Object.assign(new Error(`${code}: ${message}, '${path}'`), { code, path: String(path) })
}

export function toNodeError(error, path) {
  if (error?.code && typeof error.code === 'string' && error.code.startsWith('E')) return error
  const code =
    error instanceof vscode.FileSystemError
      ? { FileNotFound: 'ENOENT', FileExists: 'EEXIST', FileNotADirectory: 'ENOTDIR', FileIsADirectory: 'EISDIR', NoPermissions: 'EACCES' }[error.code] ?? 'EIO'
      : 'EIO'
  return nodeError(code, path, error?.message)
}

export const wrap = (path, work) => Promise.resolve().then(work).catch((error) => Promise.reject(toNodeError(error, path)))

export const decode = (bytes, options) => {
  const encoding = typeof options === 'string' ? options : options?.encoding
  return encoding ? Buffer.from(bytes).toString(encoding) : Buffer.from(bytes)
}

export const callback =
  (operation) =>
  (...args) => {
    const done = args.pop()
    operation(...args).then(
      (result) => done(null, result),
      (error) => done(error)
    )
  }

// Node's fs.exists calls back with the answer only; util.promisify knows it by this symbol
export function existsFrom(stat) {
  const promise = (path) =>
    stat(path).then(
      () => true,
      () => false
    )
  const exists = (path, done) => {
    promise(path).then(done)
  }
  exists[Symbol.for('nodejs.util.promisify.custom')] = promise
  return exists
}

// Collects the bytes and writes them when the stream ends
export function writeStreamTo(writeFile, path) {
  const chunks = []
  return new Writable({
    write(chunk, _encoding, next) {
      chunks.push(Buffer.from(chunk))
      next()
    },
    final(done) {
      writeFile(path, Buffer.concat(chunks)).then(() => done(), done)
    }
  })
}
