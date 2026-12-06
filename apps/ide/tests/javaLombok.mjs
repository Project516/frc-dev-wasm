// Java language support on a WPILib 2027 project that uses Lombok: the language server runs Lombok's agent (java-web's
// -javaagent), so the members that @Getter and @Builder generate are known. A caller of them has no error, and completion
// lists the generated getter. A file with @ExtensionMethod is analyzed in two sizes, to see whether the time grows with the
// square of the calls (javac's handler did, see scripts/patch-lombok.mjs).
// LOMBOK_QUICK=1 leaves out the @ExtensionMethod part. LOMBOK_AGENT=off turns the agent off through the project's settings: the generated members are then errors, and the time
// and memory to compare. It needs the builds of test:java-language. SMOKE_URL=<site> runs it against a deployed site.
// JAVA_DEBUG=1 prints the page's console.
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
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
  'runtime/vscode-java/java/lombok/java-web.list'
]
const missing = process.env.SMOKE_URL ? [] : needed.filter((file) => !existsSync(join(root, 'dist', file)))
if (missing.length > 0) {
  console.log(`skipped: apps/ide/dist lacks ${missing.join(', ')}; run the builds in the header of test:java-language, then pnpm build`)
  process.exit(0)
}

const AGENT = process.env.LOMBOK_AGENT !== 'off'
// The sizes of the method with @ExtensionMethod calls that the test times
const EXTENSION_CALLS = process.env.LOMBOK_QUICK || !AGENT ? [] : [100, 400]
const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`)
  if (!ok) failures.push(name)
}
const seconds = (since) => `${((Date.now() - since) / 1000).toFixed(1)} s`

const NAME = 'LombokBot'
const SOURCES = `workspace/${NAME}/src/main/java/first/robot`
const LOMBOK = 'org.projectlombok:lombok:1.18.48'
const PERSON = `package first.robot;

import lombok.Builder;
import lombok.Getter;

@Getter
@Builder
public class Person {
  private final String name;
  private final int age;
}
`
// Completion is asked for after `person.` on line 8, column 19
const USES_PERSON = `package first.robot;

public class Caller {
  int broken = "text";

  String describe() {
    Person person = Person.builder().name("Ada").age(36).build();
    return person.getName() + person.getAge();
  }
}
`
const extensionCalls = (count) => `package first.robot;

import lombok.experimental.ExtensionMethod;

@ExtensionMethod(Ext.class)
public class UsesExt${count} {
  static int run(String s) {
    int n = 0;
${'    n += s.twice().length();\n'.repeat(count)}    int broken = "text";
    return n;
  }
}
`
const EXT = `package first.robot;

public class Ext {
  public static String twice(String s) {
    return s + s;
  }
}
`

// The resident memory of the browser's processes (the page, its workers and the GPU process)
async function residentMb() {
  // Memory that the page no longer uses is not counted
  const collector = await context.newCDPSession(page)
  await collector.send('HeapProfiler.collectGarbage')
  await collector.detach()
  const cdp = await browser.newBrowserCDPSession()
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
  await cdp.detach()
  const bytes = processInfo.reduce((sum, { id }) => {
    try {
      return sum + Number(readFileSync(`/proc/${id}/statm`, 'utf8').split(' ')[1]) * 4096
    } catch {
      return sum
    }
  }, 0)
  return Math.round(bytes / 1048576)
}

const server = process.env.SMOKE_URL ? undefined : await preview({ root, appType: 'mpa', preview: { port: 4179, strictPort: false, open: false } })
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

// Writes a project file straight into the origin private file system
const writeWorkspace = (path, text) =>
  page.evaluate(
    async ({ path, text }) => {
      const parts = path.split('/')
      const name = parts.pop()
      let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('frc-dev-wasm-files')
      for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
      const writable = await (await dir.getFileHandle(name, { create: true })).createWritable()
      await writable.write(text)
      await writable.close()
    },
    { path, text }
  )

const readWorkspace = (path) =>
  page.evaluate(async (path) => {
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('frc-dev-wasm-files')
    const parts = path.split('/')
    const name = parts.pop()
    for (const part of parts) dir = await dir.getDirectoryHandle(part)
    return (await (await dir.getFileHandle(name)).getFile()).text()
  }, path)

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
    if (/frc:\S*\$\s*$/.test(text) && text.lastIndexOf(command.slice(0, 30)) >= 0) return
  }
  throw new Error(`no prompt after ${command}`)
}

// The workbench does not see files written straight into its storage, so Quick Open may not list them. The shell's
// mv and code go through the workbench.
async function openInShell(path) {
  await shell(`code ${path}`)
  await page.locator('.tab.active', { hasText: path.split('/').pop() }).waitFor({ timeout: 30_000 })
}

async function goToLine(line) {
  await page.keyboard.press('Control+G')
  await quickInputReady(page)
  await page.keyboard.type(String(line))
  await page.keyboard.press('Enter')
}

// The Problems view lists many files' problems and shows only the rows in view, so it is filtered by one file's name
const problems = () => page.locator('.markers-panel .monaco-list-row').allInnerTexts()
async function problemsOf(file) {
  const filter = page.getByPlaceholder(/^Filter/).first()
  await filter.fill(file)
  await page.waitForTimeout(500)
  // The file's own row (its name, folder and count) is not a problem
  return (await problems()).filter((row) => !row.includes('src/main/java'))
}
const typeMismatchOf = async (file) => {
  for (const start = Date.now(); ; await page.waitForTimeout(500)) {
    if ((await problemsOf(file)).some((row) => /Type mismatch/.test(row))) return
    if (Date.now() - start > Number(process.env.LOMBOK_WAIT ?? 420_000)) throw new Error(`no type error for ${file} after ${process.env.LOMBOK_WAIT ?? 420_000} ms: ${JSON.stringify(await problemsOf(''))}`)
  }
}

try {
  await page.goto(url)
  await waitForWorkbench()
  await createProject(page, { name: NAME, base: 'Timed Robot', year: YEAR })
  await waitForWorkbench()

  const gradle = await readWorkspace(`workspace/${NAME}/build.gradle`)
  await writeWorkspace(`workspace/${NAME}/build.gradle`, gradle.replace('dependencies {', `dependencies {\n    compileOnly '${LOMBOK}'\n    annotationProcessor '${LOMBOK}'`))
  // The workbench reads the project's settings when it loads
  if (!AGENT) await writeWorkspace(`workspace/${NAME}/.vscode/settings.json`, '{ "java.jdt.ls.lombokSupport.enabled": false }\n')
  await writeWorkspace(`${SOURCES}/Person.java`, PERSON)
  await writeWorkspace(`${SOURCES}/Caller.java`, USES_PERSON)
  await writeWorkspace(`${SOURCES}/Ext.java`, EXT)
  await page.reload()
  await waitForWorkbench()
  await openFile('Robot.java')
  const prompt = page.locator('.notification-toast', { hasText: 'Java language support' })
  await prompt.waitFor({ timeout: 60_000 })
  const idle = (await residentMb())
  const turnedOn = Date.now()
  await traceDiagnostics(page)
  await prompt.locator('.monaco-button', { hasText: 'Turn On' }).click()
  await page.locator('.statusbar-item', { hasText: /Java: Ready/ }).first().waitFor({ timeout: 480_000 })
  const ready = seconds(turnedOn)
  const readyMb = await residentMb()
  console.log(`measure agent=${AGENT ? 'on' : 'off'} ready=${ready} rss-before=${idle} MB rss-ready=${readyMb} MB`)
  check('the Java language server starts', true, `${ready} after turning it on`)

  // Lombok's members: the caller of the generated builder and getters has no error when the agent runs
  await openInShell('src/main/java/first/robot/Caller.java')
  await page.keyboard.press('Control+Shift+M')
  const analyzed = Date.now()
  if (process.env.JAVA_CANCEL_REPRO) {
    await page.waitForFunction(() => (globalThis.frcDevWasmJava?.serverDiagnostics?.() ?? []).some((line) => line.includes('begin problem for /Caller.java')), undefined, { timeout: 300_000 })
    await page.locator('.tab', { hasText: 'Robot.java' }).first().click()
    console.log('repro: switched to Robot.java while Caller.java reported')
  }
  try {
    await typeMismatchOf('Caller.java')
  } catch (error) {
    if (!process.env.JAVA_CANCEL_REPRO) throw error
    const reports = () => page.evaluate(() => (globalThis.frcDevWasmReports ?? []).filter((r) => r.length < 40))
    const summary = (list) => {
      const beats = list.filter((r) => r.endsWith(' beat')).map((r) => r.slice(0, 8))
      const errs = list.filter((r) => r.endsWith('stderr ok')).map((r) => r.slice(0, 8))
      return `beats ${beats.length} (first ${beats[0]}, last ${beats.at(-1)}), stderr ok ${errs.length} (first ${errs[0]}, last ${errs.at(-1)})`
    }
    console.log(`reports at the stall: ${summary(await reports())}`)
    const before = await page.evaluate(() => globalThis.frcDevWasmJava.serverDiagnostics().length)
    await page.evaluate(() => globalThis.frcDevWasmDumpThreads?.())
    await page.waitForTimeout(5_000)
    const dumps = await page.evaluate(() => (globalThis.frcDevWasmReports ?? []).filter((r) => r.includes('=== thread dump requested')))
    console.log(`stalled dump:\n${dumps.at(-1)?.slice(0, 60_000) ?? '(none)'}`)
    await page.waitForTimeout(20_000)
    console.log(`after the dump request: ${JSON.stringify(await page.evaluate((n) => globalThis.frcDevWasmJava.serverDiagnostics().slice(n), before))}`)
    console.log(`reports after the request: ${summary(await reports())}`)
    await page.locator('.tab', { hasText: 'Caller.java' }).first().click()
    const kicked = await typeMismatchOf('Caller.java').then(() => 'recovered', () => 'still none')
    console.log(`kick: switching to Caller.java ${kicked}`)
    throw error
  }
  check('the language server analyzes the caller of the generated members', true, seconds(analyzed))
  if (process.env.JAVA_CANCEL_REPRO) await page.locator('.tab', { hasText: 'Caller.java' }).first().click()
  // Robot.java was open before the server started, so it is checked again once WPILib's jars reach the server
  let robotProblems = await problemsOf('Robot.java')
  for (const start = Date.now(); robotProblems.length > 0 && Date.now() - start < 60_000; robotProblems = await problemsOf('Robot.java')) await page.waitForTimeout(1_000)
  console.log(`measure agent=${AGENT ? 'on' : 'off'} robot-java-problems=${robotProblems.length} ${JSON.stringify(robotProblems.slice(0, 2))}`)
  check('WPILib resolves in the robot class', robotProblems.length === 0, JSON.stringify(robotProblems.slice(0, 3)))
  const generated = (await problemsOf('Caller.java')).filter((row) => !/Type mismatch/.test(row))
  if (AGENT) check('the caller of the generated builder and getters has no error', generated.length === 0, JSON.stringify(generated))
  else check('without the agent the generated members are errors', generated.some((row) => /undefined|cannot be resolved/.test(row)), JSON.stringify(generated))
  if (AGENT) {
    const personProblems = await problemsOf('Person.java')
    check('the class with @Getter and @Builder has no error', personProblems.length === 0, JSON.stringify(personProblems))
  }

  // Completion after `person.` lists the generated getter
  await page.locator('.editor-instance .monaco-editor').first().click()
  await goToLine('8:19')
  const asked = Date.now()
  const listed = async () => {
    await page.keyboard.press('Control+Space')
    return page.waitForFunction(() => /getName\(\)/.test(document.querySelector('.suggest-widget')?.textContent ?? ''), undefined, { timeout: 20_000 }).then(() => true, () => false)
  }
  let found = false
  while (!found && Date.now() - asked < (AGENT ? 120_000 : 40_000)) {
    found = await listed()
    if (!found) await page.keyboard.press('Escape')
  }
  if (AGENT) check('completion lists the generated getter', found, seconds(asked))
  else check('without the agent completion does not list the generated getter', !found, seconds(asked))
  await page.keyboard.press('Escape')
  await page.screenshot({ path: join(results, `java-lombok-${AGENT ? 'on' : 'off'}.png`) })

  // @ExtensionMethod: a method with many calls to an extension method, in two sizes
  for (const count of EXTENSION_CALLS) {
    await writeWorkspace(`workspace/${NAME}/ext/UsesExt${count}.java`, extensionCalls(count))
    const started = Date.now()
    await shell(`mv ext/UsesExt${count}.java src/main/java/first/robot/UsesExt${count}.java`)
    await openInShell(`src/main/java/first/robot/UsesExt${count}.java`)
    await page.keyboard.press('Control+Shift+M')
    await typeMismatchOf(`UsesExt${count}.java`)
    console.log(`measure extension-method calls=${count} analyzed=${seconds(started)}`)
    const unresolved = (await problemsOf(`UsesExt${count}.java`)).filter((row) => !/Type mismatch/.test(row))
    if (AGENT) check(`@ExtensionMethod with ${count} calls has no error`, unresolved.length === 0, `${seconds(started)}, ${JSON.stringify(unresolved.slice(0, 2))}`)
  }
  console.log(`measure rss-end=${(await residentMb())} MB`)
} catch (error) {
  failures.push('exception')
  console.error(error)
  await page.screenshot({ path: join(results, 'java-lombok-failure.png') }).catch(() => {})
  console.log(`problems: ${JSON.stringify(await problems().catch(() => []))}`)
} finally {
  if (failures.length > 0 || process.env.JAVA_REPORT) await printDiagnosticsReport(page)
  if (errors.length > 0) console.log(`browser errors (${errors.length}):\n${errors.slice(0, 20).join('\n')}`)
  await browser.close()
  await server?.close()
}

if (failures.length > 0) {
  console.error(`failed: ${failures.join(', ')}`)
  process.exit(1)
}
console.log('java lombok ok')
