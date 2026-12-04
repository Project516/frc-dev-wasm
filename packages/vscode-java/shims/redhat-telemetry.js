// vscode-java sends no telemetry
const service = {
  send: async () => undefined,
  sendStartupEvent: async () => undefined,
  sendShutdownEvent: async () => undefined,
  dispose: async () => undefined,
  flushQueue: async () => undefined
}
export const getRedHatService = async () => ({ getTelemetryService: async () => service })
