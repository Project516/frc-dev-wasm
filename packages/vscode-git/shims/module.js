// The GitHub extension loads the extension host's @vscode/internal-github through createRequire. The
// host's loader hands that module to the built-in GitHub extension only.
export const createRequire = () => (request) => require(request)
