// The debug adapter protocol framing and the adapter over a connection, under Node
import assert from 'node:assert/strict'
import { Unframer, connectAdapter, frame } from '../src/java/dap.ts'

const text = (bytes) => new TextDecoder().decode(bytes)

// Messages split at any byte come out whole, and a message with multi-byte text keeps its byte length
const unframer = new Unframer()
const message = { seq: 1, type: 'event', event: 'output', body: { output: 'héllo\n' } }
const bytes = new Uint8Array([...frame(message), ...frame({ seq: 2 })])
const got = []
for (let i = 0; i < bytes.length; i += 7) got.push(...unframer.push(bytes.subarray(i, i + 7)))
assert.deepEqual(got, [message, { seq: 2 }])
assert.throws(() => new Unframer().push(new TextEncoder().encode('Foo: 1\r\n\r\n')), /Content-Length/)

// An adapter sends what waits for the connection, in order, and passes on what the server sends
const toClient = new TransformStream()
const sent = []
const connection = {
  readable: toClient.readable,
  writable: new WritableStream({ write: (chunk) => void sent.push(chunk) }),
  close: () => toClient.writable.close()
}
let open
const adapter = connectAdapter(() => new Promise((resolve) => (open = () => resolve(connection))))
const received = []
adapter.onDidSendMessage((m) => received.push(m))
adapter.handleMessage({ seq: 1, command: 'initialize' })
adapter.handleMessage({ seq: 2, command: 'attach' })
open()
const writer = toClient.writable.getWriter()
await writer.write(frame({ seq: 1, type: 'response', success: true }))
for (let i = 0; i < 50 && (received.length < 1 || sent.length < 2); i++) await new Promise((r) => setTimeout(r, 10))
assert.deepEqual(sent.map((c) => JSON.parse(text(c).split('\r\n\r\n')[1]).command), ['initialize', 'attach'])
assert.deepEqual(received, [{ seq: 1, type: 'response', success: true }])

// The server closing is reported once, and disposing is not
const closed = []
const second = new TransformStream()
const closing = connectAdapter(
  async () => ({ readable: second.readable, writable: new WritableStream(), close() {} }),
  (error) => closed.push(error)
)
const events = []
closing.onDidSendMessage((message) => events.push(message))
await second.writable.close()
await new Promise((r) => setTimeout(r, 50))
assert.deepEqual(closed, [undefined])
// The workbench ends the session on a terminated event
assert.deepEqual(events, [{ type: 'event', event: 'terminated', seq: 0 }])
closing.dispose()
await new Promise((r) => setTimeout(r, 50))
assert.deepEqual(closed, [undefined])
console.log('dap ok')
