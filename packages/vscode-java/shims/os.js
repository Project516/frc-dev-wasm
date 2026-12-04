// The browser as the Linux machine the Java extensions run on
export const homedir = () => '/home/frc'
export const tmpdir = () => '/tmp'
export const platform = () => 'linux'
export const type = () => 'Linux'
export const release = () => ''
export const arch = () => 'x64'
export const EOL = '\n'
export const userInfo = () => ({ username: 'frc', homedir: homedir(), shell: null, uid: 1000, gid: 1000 })
export default { homedir, tmpdir, platform, type, release, arch, EOL, userInfo }
