// The line reader that vscode-languageclient puts on the language server's stderr to fill its output channel
import { EventEmitter } from 'events'

export function createInterface({ input }) {
  const lines = new EventEmitter()
  const decoder = new TextDecoder()
  let rest = ''
  input.on('data', (chunk) => {
    const parts = (rest + (typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }))).split('\n')
    rest = parts.pop()
    for (const line of parts) lines.emit('line', line.replace(/\r$/, ''))
  })
  input.on('end', () => {
    if (rest) lines.emit('line', rest)
    lines.emit('close')
  })
  return lines
}

export default { createInterface }
