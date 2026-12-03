// glob and globSync over the files the fs shim knows: the extension's folder and the in-memory storage
import { extensionFiles, memoryPaths } from './fs.js'

const escape = (text) => text.replace(/[.+^${}()|[\]\\]/g, '\\$&')

function toRegExp(pattern) {
  let source = ''
  for (let i = 0; i < pattern.length; i++) {
    if (pattern.startsWith('**/', i)) {
      source += '(?:.*/)?'
      i += 2
    } else if (pattern[i] === '*') source += '[^/]*'
    else if (pattern[i] === '?') source += '[^/]'
    else source += escape(pattern[i])
  }
  return new RegExp(`^${source}$`)
}

export function globSync(pattern, options = {}) {
  const cwd = (options.cwd ?? '').replace(/\/?$/, '/')
  const absolute = pattern.startsWith('/')
  const match = toRegExp(absolute ? pattern : pattern.replace(/^\.\//, ''))
  const candidates = [...extensionFiles(), ...memoryPaths()]
  return candidates.flatMap((file) => {
    const shown = absolute ? file : file.startsWith(cwd) ? file.slice(cwd.length) : undefined
    return shown !== undefined && match.test(shown) ? [shown] : []
  })
}

export const glob = async (pattern, options) => globSync(pattern, options)
export default { glob, globSync }
