// Turns on Java language support (the Red Hat and Project Manager extensions, with the Eclipse JDT language server on
// java-web) in a WPILib 2027 project and checks it: a type error in a new file shows in the Problems view, completion
// on a WPILib object, hover with the javadoc of WPILib's sources, and go to definition into them. It needs the builds
// of test:2027 and `pnpm build:vscode-java`, and skips with a message when one is missing.
// Then it builds a project with a class that an annotation processor (Epilogue) generates, and checks that the language
// server stops reporting the class once the build has written it to build/generated, and that Java: Clean Java Language
// Server Workspace deletes the server's data folder and the server starts again.
// SMOKE_URL=<site> runs it against a deployed site. JAVA_RELOAD=1 also reloads the page and times the second start.
// JAVA_DEBUG=1 prints the page's console.
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { JAVA_WEB_YEARS, WPILIB_YEARS } from '../../../packages/runtime/src/years.ts'
import { createProject, runCommand } from './wpilib.mjs'
import { quickInputReady } from './quickInput.mjs'
import { printDiagnosticsReport, traceDiagnostics } from './javaDiagnostics.mjs'
import { preview } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const results = join(root, 'test-results')
mkdirSync(results, { recursive: true })

const YEAR = '2027'
if (!WPILIB_YEARS.includes(YEAR) || !JAVA_WEB_YEARS.includes(YEAR)) {
  console.log(`skipped: ${YEAR} is not in WPILIB_YEARS (packages/runtime/src/years.ts)`)
  process.exit(0)
}
const needed = [
  'runtime/java-web/java-web.js',
  `runtime/${YEAR}/manifest.json`,
  `runtime/${YEAR}/vscode-wpilib/dist/browser/extension.js`,
  `runtime/${YEAR}/frcdevwasm-jdtls.jar`,
  'runtime/vscode-java/java/dist/browser/extension.js',
  'runtime/vscode-java/java/server/plugins/java-web.list',
  'runtime/vscode-java/java-dependency/dist/browser/extension.js'
]
const missing = process.env.SMOKE_URL ? [] : needed.filter((file) => !existsSync(join(root, 'dist', file)))
if (missing.length > 0) {
  console.log(`skipped: apps/ide/dist lacks ${missing.join(', ')}; run the builds in the header of this file and of test:2027, then pnpm build`)
  process.exit(0)
}

const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`)
  if (!ok) failures.push(name)
}
const seconds = (since) => `${((Date.now() - since) / 1000).toFixed(1)} s`

const NAME = 'JavaBot'
// The package line of Robot.java comes first. Line 8 is where completion is asked for, and line 3 is where hover and go to definition are.
const CHECK_LINES = ['', 'import org.wpilib.math.geometry.Rotation2d;', '', 'class JavaLanguageCheck {', '  int broken = "text";', '  void check(Rotation2d rotation) {', '    rotation.', '  }', '}']

// Without the single page fallback, a missing file is a 404: java-web takes an answer for a file or a folder that is there
const server = process.env.SMOKE_URL ? undefined : await preview({ root, appType: 'mpa', preview: { port: 4177, strictPort: false, open: false } })
const url = process.env.SMOKE_URL ?? server.resolvedUrls?.local[0]
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1400, height: 850 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => {
  if (process.env.JAVA_DEBUG) console.log(`[console ${m.type()}] ${m.text().slice(0, 500)}`)
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`)
})

async function waitForWorkbench() {
  await page.waitForSelector('.monaco-workbench .statusbar', { timeout: 120_000 })
  await page.locator('.statusbar-item', { hasText: 'WPILib' }).first().waitFor({ timeout: 30_000 })
}

const shellScreen = () => page.locator('.terminal-wrapper:visible .xterm-rows').first().innerText()

// Runs a command in a new FRC Shell and returns once the prompt is back
async function shell(command, timeout = 60_000) {
  await runCommand(page, 'Terminal: Create New Terminal')
  await page.waitForFunction(() => /frc:\S*\$\s*$/.test([...document.querySelectorAll('.terminal-wrapper')].find((w) => w.offsetParent)?.querySelector('.xterm-rows')?.innerText ?? ''), undefined, { timeout: 30_000 })
  await page.waitForFunction(() => {
    const input = [...document.querySelectorAll('.terminal-wrapper')].find((w) => w.offsetParent)?.querySelector('.xterm-helper-textarea')
    input?.focus()
    return !!input && document.activeElement === input
  }, undefined, { timeout: 10_000 })
  await page.keyboard.type(command, { delay: 4 })
  await page.keyboard.press('Enter')
  for (const start = Date.now(); Date.now() - start < timeout; await page.waitForTimeout(200)) {
    const text = await shellScreen()
    const at = text.lastIndexOf(command.slice(0, 30))
    if (/frc:\S*\$\s*$/.test(text) && at >= 0) return
  }
  throw new Error(`no prompt after ${command}`)
}

// Quick open lists a file that was created a moment ago once its search has noticed it, so it asks again until then
async function openFile(name) {
  const row = page.locator('.quick-input-list .monaco-list-row', { hasText: name }).first()
  for (let attempt = 0; ; attempt++) {
    await page.keyboard.press('Control+P')
    await quickInputReady(page)
    await page.keyboard.type(name)
    try {
      await row.waitFor({ timeout: 10_000 })
      break
    } catch (error) {
      if (attempt >= 8) throw error
      await page.keyboard.press('Escape')
    }
  }
  await page.keyboard.press('Enter')
  await page.locator('.tab.active', { hasText: name }).waitFor({ timeout: 30_000 })
}

// The line of the editor on show, as the Go to Line box takes it
async function goToLine(line) {
  await page.keyboard.press('Control+G')
  await quickInputReady(page)
  await page.keyboard.type(String(line))
  await page.keyboard.press('Enter')
}

const problems = () => page.locator('.markers-panel .monaco-list-row').allInnerTexts()

// Waits for the language server to report the type error of the check file, and returns the seconds it took
async function waitForDiagnostic(since) {
  await page.keyboard.press('Control+Shift+M')
  await page.waitForFunction(
    () => [...document.querySelectorAll('.markers-panel .monaco-list-row')].some((row) => /Type mismatch/.test(row.textContent ?? '')),
    undefined,
    { timeout: 420_000 }
  )
  return seconds(since)
}

try {
  await page.goto(url)
  await waitForWorkbench()
  await createProject(page, { name: NAME, base: 'Timed Robot', year: YEAR })
  await waitForWorkbench()

  // Off until it is turned on: the first Java file asks
  await openFile('Robot.java')
  const prompt = page.locator('.notification-toast', { hasText: 'Java language support' })
  await prompt.waitFor({ timeout: 60_000 })
  check('a Java file asks to turn on Java language support, and says how long the first start takes', /about a minute/.test(await prompt.innerText()))
  check('the Java language server is not running before it is turned on', (await page.locator('.statusbar-item', { hasText: /Java: / }).count()) === 0)
  const turnedOn = Date.now()
  await traceDiagnostics(page)
  await prompt.locator('.monaco-button', { hasText: 'Turn On' }).click()

  // A file added after the language server started reaches it through the file watcher, not the copy made at start
  await page.locator('.statusbar-item', { hasText: /Java: Ready/ }).first().waitFor({ timeout: 420_000 })
  check('the Java language server starts', true, `${seconds(turnedOn)} after turning it on`)
  // The server lists its delegate commands for the client once, sometimes before the debugger's and Project Manager's bundles have started
  let missingCommands
  for (const start = Date.now(); Date.now() - start < 30_000; await page.waitForTimeout(500)) {
    missingCommands = await page.evaluate(async () => (await globalThis.frcDevWasmJava.missingDelegateCommands?.()) ?? ['(the Java extension set no missingDelegateCommands)'])
    if (missingCommands.length === 0) break
  }
  check('every delegate command of the Java extensions is a client command', missingCommands.length === 0, missingCommands.join(', '))
  // `code` opens it directly: Quick Open's file index can take over a minute to list a new file
  await shell(`d=$(echo src/main/java/*/robot) && (grep -m1 '^package' $d/Robot.java; printf '%s\\n' ${CHECK_LINES.map((line) => `'${line}'`).join(' ')}) > $d/JavaLanguageCheck.java && code $d/JavaLanguageCheck.java`)
  await page.locator('.tab.active', { hasText: 'JavaLanguageCheck.java' }).waitFor({ timeout: 30_000 })
  const diagnosed = await waitForDiagnostic(turnedOn)
  check('the Problems view shows the type error of a new file', true, `${diagnosed} after turning it on`)
  check('the type error comes from the Java language server', (await problems()).some((row) => /Type mismatch: cannot convert from String to int/.test(row)), JSON.stringify(await problems()))
  // Robot.java was open before the server started, so it can be checked before WPILib's jars reach the server. It is
  // checked again when they arrive.
  const robotClean = await page
    .waitForFunction(() => ![...document.querySelectorAll('.markers-panel .monaco-list-row')].some((row) => (row.textContent ?? '').startsWith('Robot.java')), undefined, { timeout: 60_000 })
    .then(() => true, () => false)
  check('Robot.java, open since before the server started, has no errors', robotClean, robotClean ? '' : JSON.stringify(await problems()))

  // Completion of a WPILib class, which is on the project's classpath
  await page.locator('.editor-instance .monaco-editor').first().click()
  await goToLine(8)
  await page.keyboard.press('End')
  const completionAsked = Date.now()
  // The first request waits for the language server to index the JDK, so it is asked again until the list shows
  const suggestions = () => page.locator('.suggest-widget').innerText().catch(() => '')
  for (;;) {
    await page.keyboard.press('Control+Space')
    const shown = await page.waitForFunction(() => /get(Degrees|Radians)/.test(document.querySelector('.suggest-widget')?.textContent ?? ''), undefined, { timeout: 20_000 }).then(() => true, () => false)
    if (shown) break
    if (Date.now() - completionAsked > 300_000) throw new Error(`no completion after 300 s: ${JSON.stringify(await suggestions())}`)
    await page.keyboard.press('Escape')
  }
  check('completion lists the methods of a WPILib class', true, `${seconds(completionAsked)}`)
  await page.keyboard.press('Escape')

  // Hover on the import of Rotation2d shows the javadoc from WPILib's sources jar
  const token = page.locator('.view-line span', { hasText: /^Rotation2d$/ }).first()
  await token.hover()
  const hover = page.locator('.monaco-hover:visible', { hasText: 'Rotation2d' })
  await hover.waitFor({ timeout: 60_000 })
  await page.waitForFunction(() => /2D coordinate frame/.test(document.querySelector('.monaco-hover')?.textContent ?? ''), undefined, { timeout: 60_000 })
  check('hover shows the javadoc of a WPILib class', true)

  // Go to definition opens the class from WPILib's sources
  await page.keyboard.press('Escape')
  await token.click()
  await page.keyboard.press('F12')
  await page.locator('.tab', { hasText: /Rotation2d\.(java|class)/ }).first().waitFor({ timeout: 60_000 })
  check('go to definition opens the WPILib class', true)
  await page.screenshot({ path: join(results, 'java-language.png') })

  // PROBE (temporary): defaults send no willSaveWaitUntil; organize imports on save sends it and removes an unused import
  {
    let sent = 0
    page.on('console', (m) => (m.text().includes('[probe willSave sent]') ? sent++ : undefined))
    const text = () => page.locator('.editor-instance .monaco-editor:visible .view-lines').first().innerText()
    const addImportAndSave = async () => {
      await page.locator('.tab', { hasText: 'JavaLanguageCheck.java' }).first().click()
      await page.locator('.editor-instance .monaco-editor:visible').first().click()
      await goToLine(2)
      await page.keyboard.press('End')
      await page.keyboard.insertText('\nimport java.util.List;')
      await page.keyboard.press('Control+S')
      await page.waitForTimeout(8_000)
    }
    try {
      await addImportAndSave()
      console.log(`PROBE defaults: ${sent} requests sent, unused import kept: ${/java\.util\.List/.test(await text())}`)
      await shell(`mkdir -p .vscode && { [ -f .vscode/settings.json ] || echo '{}' > .vscode/settings.json; } && jq '. + {"java.saveActions.organizeImports": true}' .vscode/settings.json > s.tmp && cat s.tmp > .vscode/settings.json && cat .vscode/settings.json`)
      console.log(`PROBE settings: ${(await shellScreen()).trimEnd().slice(-300)}`)
      await page.waitForTimeout(5_000)
      const before = sent
      await addImportAndSave()
      const count = sent - before
      await shell('f=$(echo src/main/java/*/robot/JavaLanguageCheck.java) && echo "List $(grep -c java.util.List $f) Rotation2d $(grep -c "import org.wpilib.math.geometry.Rotation2d" $f)"')
      console.log(`PROBE organize imports on: ${count} requests sent, file: ${(await shellScreen()).trimEnd().split('\n').filter((l) => /^List \d/.test(l.trim())).pop()}`)
    } catch (error) {
      console.log(`PROBE failed: ${error}`)
    }
  }

  if (process.env.JAVA_RELOAD) {
    const reloaded = Date.now()
    await page.reload()
    await waitForWorkbench()
    await openFile('JavaLanguageCheck.java')
    check('the language server starts again after a reload', true, `${await waitForDiagnostic(reloaded)} after the reload`)
  }
  // A class that a processor generates: Epilogue writes AnnotatedCheckLogger for a @Logged class. The language server runs no
  // processors, so it reports the class until a build writes it to build/generated, as Gradle does. The type error of the
  // check file is replaced, since it would fail the build (coreutils, which has rm, is not built in every checkout).
  await shell(`d=$(echo src/main/java/*/robot) && p=$(grep -m1 '^package' $d/Robot.java) && printf '%s\\n' "$p" 'class JavaLanguageCheck {}' > $d/JavaLanguageCheck.java && printf '%s\\n' "$p" 'import org.wpilib.epilogue.Logged;' '@Logged public class AnnotatedCheck { double speed = 1.0; }' > $d/AnnotatedCheck.java && printf '%s\\n' "$p" 'class UsesGenerated { AnnotatedCheckLogger logger = new AnnotatedCheckLogger(); }' > $d/UsesGenerated.java && code $d/UsesGenerated.java`)
  await page.locator('.tab.active', { hasText: 'UsesGenerated.java' }).waitFor({ timeout: 30_000 })
  await page.keyboard.press('Control+Shift+M')
  const reported = () => [...document.querySelectorAll('.markers-panel .monaco-list-row')].some((row) => /AnnotatedCheckLogger cannot be resolved/.test(row.textContent ?? ''))
  await page.waitForFunction(reported, undefined, { timeout: 120_000 })
  check('the language server reports a class that a processor generates before the first build', true)
  const built = Date.now()
  await shell('./gradlew build', 300_000)
  await shell('test -f build/generated/sources/annotationProcessor/java/main/*/robot/AnnotatedCheckLogger.java && echo found $((6*7))', 30_000)
  check('the build writes the generated source to build/generated/sources/annotationProcessor/java/main', /found 42/.test(await shellScreen()))
  // The shell took the panel, so the Problems view is shown again: a hidden one has no rows and would pass at once.
  // The generated file itself has a warning (Epilogue always imports EpilogueLoggers), so only the error counts.
  await page.keyboard.press('Control+Shift+M')
  await page.waitForFunction(
    () => {
      const panel = document.querySelector('.markers-panel')
      return panel instanceof HTMLElement && panel.offsetParent !== null && ![...panel.querySelectorAll('.monaco-list-row')].some((row) => /AnnotatedCheckLogger cannot be resolved/.test(row.textContent ?? ''))
    },
    undefined,
    { timeout: 180_000 }
  )
  check('the language server stops reporting the generated class once the build has written it', true, `${seconds(built)} after starting the build`)

  // The server's index of the project is in the VM's /files, which java-web keeps in IndexedDB. A file of ours in it shows
  // whether the folder is deleted, since the restarted server writes its own files there again.
  const dataFiles = () => page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('java-web', 1)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const files = open.result.transaction('files', 'readonly').objectStore('files')
      const keys = files.getAllKeys()
      keys.onsuccess = () => resolve(keys.result.filter((key) => key.includes('/jdtls/')))
    }
  }))
  const marked = await page.evaluate(async (keys) => {
    const root = keys.find((key) => /\/jdtls\/[^/]+\/\.metadata\//.test(key))?.replace(/\/\.metadata\/.*$/, '')
    if (!root) return false
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('java-web', 1)
      open.onsuccess = () => {
        const tx = open.result.transaction('files', 'readwrite')
        tx.objectStore('files').put({ data: new Uint8Array([1]), mtime: Date.now() }, `${root}/clean-check.txt`)
        tx.oncomplete = () => resolve(undefined)
        tx.onerror = () => reject(tx.error)
      }
    })
    return true
  }, await dataFiles())
  check('the language server has written its index to the data folder', marked)
  const cleanKey = (await dataFiles()).find((key) => key.endsWith('/clean-check.txt'))
  await runCommand(page, 'Java: Clean Java Language Server Workspace')
  const reloaded = page.waitForEvent('load', { timeout: 60_000 })
  await page.locator('.notification-toast .monaco-button', { hasText: 'Reload and delete' }).first().click()
  await reloaded
  await waitForWorkbench()
  const restarted = Date.now()
  await openFile('UsesGenerated.java')
  // The status bar says Ready once the server has started and imported the project
  await page.locator('.statusbar-item', { hasText: 'Java: Ready' }).waitFor({ timeout: 420_000 })
  check('the language server starts again after cleaning its workspace', true, `${seconds(restarted)} after the reload`)
  const after = await dataFiles()
  check('cleaning the workspace deleted the data folder before the server started', !!cleanKey && !after.includes(cleanKey), `${after.length} files in it now`)
  check('the server wrote its index again', after.some((key) => /\/\.metadata\//.test(key)))
} catch (error) {
  failures.push('exception')
  console.error(error)
  await page.screenshot({ path: join(results, 'java-language-failure.png') }).catch(() => {})
  console.log(`problems: ${JSON.stringify(await problems().catch(() => []))}`)
} finally {
  if (failures.length > 0) await printDiagnosticsReport(page)
  if (errors.length > 0) console.log(`browser errors (${errors.length}):\n${errors.slice(0, 20).join('\n')}`)
  await browser.close()
  await server?.close()
}

if (failures.length > 0) {
  console.error(`failed: ${failures.join(', ')}`)
  process.exit(1)
}
