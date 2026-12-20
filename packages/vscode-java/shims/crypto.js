// Random IDs come from the browser's Web Crypto. Hashes and random bytes would need Node's.
const unavailable = (name) => () => {
  throw new Error(`crypto.${name} is not available in the browser`)
}
export const randomUUID = () => globalThis.crypto.randomUUID()
export const randomBytes = unavailable('randomBytes')
export const createHash = unavailable('createHash')
export default { randomUUID, randomBytes, createHash }
