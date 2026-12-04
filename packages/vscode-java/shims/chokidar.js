// Nothing watches files outside the workbench in the browser
const watcher = { on: () => watcher, close: async () => undefined }
export const watch = () => watcher
export default { watch }
