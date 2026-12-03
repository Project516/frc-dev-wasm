// Node modules that need sockets or native code, which the browser does not have. Using them fails, and
// the extensions fall back as they do when they are missing.
const unavailable = (name) => () => {
  throw new Error(`${name} is not available in the browser`)
}
export const createServer = unavailable('net.createServer')
export const connect = unavailable('net.connect')
export const createConnection = unavailable('net.createConnection')
export const createInterface = unavailable('readline.createInterface')
export const randomBytes = unavailable('crypto.randomBytes')
export const createHash = unavailable('crypto.createHash')
export const Octokit = class {
  constructor() {
    throw new Error('@octokit/rest is not available in the browser')
  }
}
export const globby = async () => []
export default {}
