// jdk-utils finds JDKs by running them and reading files. The browser has one JDK, java-web's /jdk, which
// the fs shim describes.
export const JAVA_FILENAME = 'java'
export const JAVAC_FILENAME = 'javac'

const runtime = { homedir: '/jdk', hasJava: true, hasJavac: true, version: { java_version: '25', major: 25 }, isJavaHomeEnv: true }

export async function getRuntime(homedir) {
  return homedir === runtime.homedir ? runtime : undefined
}
export async function findRuntimes() {
  return [runtime]
}
export const getSources = () => ['JAVA_HOME']
