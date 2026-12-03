// The logger of the Java extension, without files. Its lines go to the browser console.
const logger = {
  add() {
    return logger
  },
  info: (...args) => console.debug('[java]', ...args),
  warn: (...args) => console.warn('[java]', ...args),
  error: (...args) => console.error('[java]', ...args),
  debug: (...args) => console.debug('[java]', ...args)
}
export const createLogger = () => logger
export const format = { combine: () => undefined, timestamp: () => undefined, prettyPrint: () => undefined }
export const transports = {}
export default { createLogger, format, transports }
