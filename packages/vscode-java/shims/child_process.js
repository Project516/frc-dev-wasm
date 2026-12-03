// Starts the Java language server in a java-web VM through the IDE's host (frcDevWasmJava, set by the page), with the
// ChildProcess events and streams that vscode-languageclient reads. Other programs do not exist in the browser.
import { Buffer } from 'buffer'
import { EventEmitter } from 'events'
import { PassThrough, Writable } from 'readable-stream'

const unavailable = (command) => Object.assign(new Error(`${command}: starting programs is not available in the browser`), { code: 'ENOENT' })

let nextPid = 2000

export function spawn(command, args = [], options = {}) {
  const host = globalThis.frcDevWasmJava
  const child = new EventEmitter()
  child.pid = nextPid++
  child.killed = false
  child.exitCode = null
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  let vm
  child.kill = () => {
    child.killed = true
    vm?.then((server) => server.kill(), () => undefined)
    return true
  }
  child.stdin = new Writable({
    write(chunk, _encoding, done) {
      if (!vm) return done(unavailable(command))
      vm.then((server) => server.write(Buffer.from(chunk))).then(() => done(), done)
    }
  })
  if (!host || !String(command).endsWith('/bin/java')) {
    queueMicrotask(() => child.emit('error', unavailable(command)))
    return child
  }
  vm = host.start({
    args: [...args],
    cwd: options.cwd,
    stdout: (bytes) => child.stdout.write(Buffer.from(bytes)),
    stderr: (text) => child.stderr.write(text),
    exit: (code) => {
      child.exitCode = code
      child.stdout.end()
      child.stderr.end()
      setTimeout(() => {
        child.emit('exit', code, null)
        child.emit('close', code, null)
      })
    }
  })
  vm.catch((error) => child.emit('error', error))
  return child
}

export function exec(command, ...args) {
  const done = args.pop()
  queueMicrotask(() => done(unavailable(command), '', ''))
}

export function execFile(file, ...args) {
  const done = args.pop()
  queueMicrotask(() => done(unavailable(file), '', ''))
}

export function execFileSync(file) {
  throw unavailable(file)
}

export function spawnSync(command) {
  return { error: unavailable(command), status: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) }
}

export default { spawn, exec, execFile, execFileSync, spawnSync }
