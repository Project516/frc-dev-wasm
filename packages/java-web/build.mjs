// Builds java-web, the JVM that runs WPILib 2027 (Java 25) in the browser, from its sources at COMMIT in
// .cache/java-web/source, and copies it into apps/ide/public/runtime/java-web/: java-web.js, its worker, boot.pack
// and jdk/ (image.jar with java.base, one jar per other module, app.pack, javac.pack and the OpenJDK license notices).
// Skips unless a season of WPILIB_YEARS runs on java-web; `--force` builds it anyway.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { JAVA_WEB_YEARS, WPILIB_YEARS } from '../runtime/src/years.ts'

// Built from source because npm does not serve the releases after 0.1.3
const REPO = 'https://github.com/Project516/java-web.git'
const COMMIT = '08b233fe16f55d5691df0e7dd9bfcce403bd3cc7'

const ROOT = path.resolve(import.meta.dirname, '..', '..')
const OUT = path.join(ROOT, 'apps', 'ide', 'public', 'runtime', 'java-web')
const SOURCE = path.join(ROOT, '.cache', 'java-web', 'source')
const DIST = path.join(SOURCE, 'dist')
// where java-web's build-jdk.sh downloads the Temurin JDKs it links the image from
const DOWNLOADS = path.join(ROOT, '.cache', 'java-web', 'downloads')

if (!process.argv.includes('--force') && !WPILIB_YEARS.some((year) => JAVA_WEB_YEARS.includes(year))) {
  console.log('no season in WPILIB_YEARS runs on java-web, skipping (--force builds it)')
  process.exit(0)
}

const stamp = path.join(OUT, '.version')
// jdk.localedata.jar is checked too, since earlier builds of the same commit left it out
const copied = ['java-web.js', 'jdk/jdk.localedata.jar'].every((file) => fs.existsSync(path.join(OUT, file)))
if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === COMMIT && copied && fs.existsSync(path.join(DIST, 'node.js'))) {
  console.log(`java-web ${COMMIT} is in ${OUT}`)
  process.exit(0)
}

fs.rmSync(stamp, { force: true })
const run = (cmd, args, env) => execFileSync(cmd, args, { cwd: SOURCE, stdio: 'inherit', env: { ...process.env, ...env } })
fs.rmSync(SOURCE, { recursive: true, force: true })
fs.mkdirSync(SOURCE, { recursive: true })
run('git', ['init', '-q'])
run('git', ['fetch', '-q', '--depth', '1', REPO, COMMIT])
run('git', ['checkout', '-q', 'FETCH_HEAD'])
run('pnpm', ['install', '--frozen-lockfile'])
run('pnpm', ['jdk'], { XDG_CACHE_HOME: DOWNLOADS })
run('pnpm', ['build'])
// test/frc.mjs runs dist/node.js; nothing else is needed
for (const dir of ['build', 'node_modules', '.git']) fs.rmSync(path.join(SOURCE, dir), { recursive: true, force: true })
fs.rmSync(DOWNLOADS, { recursive: true, force: true })

fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
// The files of java-web's npm package. jdk.localedata (26 MB) is only read by a program that formats other locales, and by
// the Java language server's indexer of the JDK, which reads every module.
fs.cpSync(path.join(DIST, 'java-web.js'), path.join(OUT, 'java-web.js'))
fs.cpSync(path.join(DIST, 'java-web-worker.js'), path.join(OUT, 'java-web-worker.js'))
fs.cpSync(path.join(DIST, 'boot.pack'), path.join(OUT, 'boot.pack'))
for (const name of fs.readdirSync(path.join(DIST, 'jdk'))) {
  if (name.endsWith('.jar') || ['app.pack', 'javac.pack', 'legal'].includes(name)) {
    fs.cpSync(path.join(DIST, 'jdk', name), path.join(OUT, 'jdk', name), { recursive: true })
  }
}
fs.writeFileSync(stamp, COMMIT)
console.log(`built java-web ${COMMIT} into ${OUT}`)
