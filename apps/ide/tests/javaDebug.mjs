// Debug Robot Code for a WPILib 2027 TimedRobot, with the Debugger for Java (vscode-java-debug) on the Java language
// server: a line breakpoint in a method that robotPeriodic calls stops the simulated robot program, the Variables view
// shows a local, Step Over moves a line, the Debug Console evaluates an expression, Continue resumes, a function breakpoint
// stops in a method, Restart runs the robot program again and Stop ends the session and the robot. Before Java language
// support is on, Debug Robot Code says what it needs.
// It needs the builds of test:java-language, and a java-web with the jdk.jdi module (pnpm build:java-web). It skips with
// a message when one is missing. SMOKE_URL=<site> runs it against a deployed site. JAVA_DEBUG=1 prints the page's console.
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { JAVA_WEB_YEARS, WPILIB_YEARS } from '../../../packages/runtime/src/years.ts'
import { createProject, runCommand } from './wpilib.mjs'
import { quickInputReady } from './quickInput.mjs'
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
  'runtime/vscode-java/java-debug/dist/browser/extension.js',
  'runtime/vscode-java/java-debug/server/java-web.list',
  'runtime/java-web/jdk/jdk.jdi.jar'
]
const missing = process.env.SMOKE_URL ? [] : needed.filter((file) => !existsSync(join(root, 'dist', file)))
if (missing.length > 0) {
  console.log(`skipped: apps/ide/dist lacks ${missing.join(', ')}; run the builds in the header of this file and of test:java-language, then pnpm build`)
  process.exit(0)
}

const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`)
  if (!ok) failures.push(name)
}
const seconds = (since) => `${((Date.now() - since) / 1000).toFixed(1)} s`

const NAME = 'DebugBot'
// Line 16 is the breakpoint, where robotPeriodic calls a method with the tick count
const ROBOT = `package first.robot;

import org.wpilib.framework.TimedRobot;

public class Robot extends TimedRobot {
  private int aTicks;

  private int square(int n) {
    int result = n * n;
    return result;
  }

  @Override
  public void robotPeriodic() {
    aTicks++;
    int squared = square(aTicks);
    if (aTicks % 50 == 0) {
      System.out.println("tick " + aTicks + " squared " + squared);
    }
  }
}
`
const BREAKPOINT_LINE = 16
const FLAG = 'frc-dev-wasm.javaDebug'

const server = process.env.SMOKE_URL ? undefined : await preview({ root, appType: 'mpa', preview: { port: 4178, strictPort: false, open: false } })
const url = process.env.SMOKE_URL ?? server.resolvedUrls?.local[0]
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1400, height: 850 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => {
  if (m.text().startsWith('[diag')) console.log(m.text().slice(0, 900))
  else if (process.env.JAVA_DEBUG) console.log(`[console ${m.type()}] ${m.text().slice(0, 500)}`)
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

async function goToLine(line) {
  await page.keyboard.press('Control+G')
  await quickInputReady(page)
  await page.keyboard.type(String(line))
  await page.keyboard.press('Enter')
}

const variables = () => page.locator('.debug-pane .monaco-list-row').allInnerTexts()
const stoppedLine = () => page.locator('.monaco-editor .debug-top-stack-frame-line').first().evaluate((el) => el.parentElement?.querySelector('.view-line')?.textContent ?? el.textContent ?? '').catch(() => '')
const toolbar = page.locator('.debug-toolbar')
// A context menu item takes the mouse over it before the click, as a user's mouse does
async function chooseMenuItem(label) {
  const item = page.locator('.context-view .action-item', { hasText: label }).first()
  await item.waitFor({ timeout: 15_000 })
  await item.hover()
  await page.waitForTimeout(250)
  await item.click({ delay: 50 })
}

try {
  await page.goto(url)
  await waitForWorkbench()
  await createProject(page, { name: NAME, base: 'Timed Robot', year: YEAR })
  await waitForWorkbench()

  // A window that has not run Java language support has no debugger services, so the command says what it needs
  const asked = Date.now()
  await runCommand(page, 'WPILib: Debug Robot Code')
  const prompt = page.locator('.notification-toast', { hasText: 'Debug Robot Code needs Java language support' })
  await prompt.waitFor({ timeout: 60_000 })
  const text = await prompt.innerText()
  check('Debug Robot Code says it needs Java language support, and how long it takes and that the window reloads', /about a minute/.test(text) && /reloads once/.test(text), JSON.stringify(text))
  check('nothing started behind the user\'s back', (await page.locator('.statusbar-item', { hasText: /Java: / }).count()) === 0, seconds(asked))
  await page.screenshot({ path: join(results, 'java-debug-prompt.png') })
  await page.locator('.notification-toast', { hasText: 'Debug Robot Code needs Java language support' }).hover()
  await prompt.locator('.codicon-notifications-clear, .codicon-close').first().click({ timeout: 5_000 }).catch(() => page.keyboard.press('Escape'))

  // The services are there from the load after Java language support was on, which a start of it remembers
  await page.evaluate((key) => localStorage.setItem(key, 'on'), FLAG)
  await page.reload()
  await waitForWorkbench()
  await writeWorkspace(`workspace/${NAME}/src/main/java/first/robot/Robot.java`, ROBOT)
  await openFile('Robot.java')
  // The editor can show the file as it was before the write
  await page.waitForFunction(() => /private int square/.test(document.querySelector('.editor-instance .monaco-editor .view-lines')?.textContent ?? ''), undefined, { timeout: 30_000 }).catch(() => undefined)
  // The first Java file asks to turn Java language support on: this test turns it on through Debug Robot Code
  await page.locator('.notification-toast', { hasText: 'Java language support' }).locator('.codicon-notifications-clear, .codicon-close').first().click({ timeout: 5_000 }).catch(() => undefined)
  await page.locator('.editor-instance .monaco-editor').first().click()
  await goToLine(BREAKPOINT_LINE)
  await page.keyboard.press('F9')
  await page.locator('.monaco-editor .codicon-debug-breakpoint').first().waitFor({ timeout: 30_000 })
  check('a breakpoint is set on the line of the method', true)

  // Debug Robot Code turns Java language support on once asked, builds, and starts the robot program waiting for the debugger
  const started = Date.now()
  await runCommand(page, 'WPILib: Debug Robot Code')
  await page.locator('.notification-toast', { hasText: 'Debug Robot Code needs Java language support' }).locator('.monaco-button', { hasText: 'Turn On' }).click({ timeout: 60_000 })
  // The extension picker, as for Simulate Robot Code, comes after Java language support started and the build ran. The
  // Sim GUI is left out: its WebAssembly build is a lot of memory beside the language server.
  const picker = page.locator('.quick-input-widget input[placeholder="Pick extensions to run"]')
  await picker.waitFor({ timeout: 480_000 })
  await page.waitForTimeout(300)
  const gui = page.locator('.quick-input-list .monaco-list-row', { hasText: 'Sim GUI' }).first()
  if ((await gui.getAttribute('aria-checked')) === 'true') await gui.click()
  await page.keyboard.press('Enter')
  await toolbar.waitFor({ timeout: 480_000 })
  check('the debug toolbar shows', true, `${seconds(started)} after Debug Robot Code`)

  // The program stops at the breakpoint
  await page.waitForFunction(() => document.querySelector('.monaco-editor .debug-top-stack-frame-line') !== null, undefined, { timeout: 120_000, polling: 500 })
  check('the robot program stops at the breakpoint', true, seconds(started))
  await page.screenshot({ path: join(results, 'java-debug-stopped.png') })
  const panes = () => page.locator('.debug-pane').allInnerTexts().then((t) => t.join('\n'))
  check('the Call Stack shows the main thread paused on the breakpoint', /PAUSED ON BREAKPOINT/.test(await panes()))

  // The Variables view lists the arguments and locals of the frame, with the value of each. The first scope is open by default,
  // but a new frame can show it closed.
  const variable = (name) => page.locator('.debug-pane .monaco-list-row', { hasText: new RegExp(`^${name}\\b`) }).first()
  const value = async (name) => (await variable(name).innerText({ timeout: 1_000 }).catch(() => '')).replace(/\s+/g, ' ').trim()
  const showLocals = async () => {
    const local = page.locator('.debug-pane .monaco-list-row', { hasText: /^Local$/ }).first()
    await local.waitFor({ timeout: 60_000 })
    if ((await local.getAttribute('aria-expanded')) === 'false') await local.click()
  }
  // The call stack of the paused thread, whose row starts closed
  const showFrames = async () => {
    const thread = page.locator('.debug-pane .monaco-list-row', { hasText: /^Thread \[main\]/ }).first()
    const twistie = thread.locator('.monaco-tl-twistie.collapsed')
    if ((await twistie.count()) > 0) await twistie.first().click()
  }
  const frames = async () => {
    await showFrames()
    return page
      .locator('.debug-pane .monaco-list-row', { hasText: /Robot\.\w+\(/ })
      .first()
      .innerText({ timeout: 5_000 })
      .then((text) => text.replace(/\s+/g, ' ').trim(), () => '')
  }
  const topFrameIs = async (prefix) => {
    for (let i = 0; i < 120; i++) {
      if ((await frames()).startsWith(prefix)) return
      await page.waitForTimeout(500)
    }
    throw new Error(`the top frame is not ${prefix}: ${await frames()}`)
  }
  await showLocals()
  await variable('this').waitFor({ timeout: 60_000 })
  await topFrameIs('Robot.robotPeriodic(')
  check('the Call Stack shows the frame of robotPeriodic on top', true)

  // The Debug Console evaluates an expression in the stopped frame: aTicks has been incremented to 1
  // The program may still be running when the expression is sent, so it is sent again until the result shows
  const evaluate = async (expression, result) => {
    await page.locator('.panel .action-label', { hasText: 'Debug Console' }).first().click()
    for (let attempt = 0; ; attempt++) {
      await page.locator('.repl .repl-input-wrapper .monaco-editor').first().click()
      await page.keyboard.type(expression)
      await page.keyboard.press('Enter')
      const shown = await page.waitForFunction((want) => [...document.querySelectorAll('.repl .monaco-list-row')].some((row) => (row.textContent ?? '').trim() === want), result, { timeout: 10_000, polling: 500 }).then(() => true, () => false)
      if (shown) return
      if (attempt >= 5) throw new Error(`the Debug Console did not evaluate ${expression} to ${result}`)
    }
  }
  await evaluate('aTicks * 10', '10')
  check('the Debug Console evaluates aTicks * 10 to 10', true)

  // Step Into enters square, whose argument is the Variables view's local
  await toolbar.locator('.codicon-debug-step-into').click()
  await topFrameIs('Robot.square(')
  await showLocals()
  await variable('n').waitFor({ timeout: 60_000 })
  check('Step Into enters the called method and the Variables view shows its argument n', (await value('n')) === 'n = 1' && /^Robot\.square\(/.test(await frames()), `${await value('n')}, ${await frames()}`)

  // Step Over moves to the next line, where result has a value
  await toolbar.locator('.codicon-debug-step-over').click()
  await variable('result').waitFor({ timeout: 60_000 })
  check('Step Over moves to the next line and the Variables view shows result', (await value('result')) === 'result = 1', await value('result'))

  // An expression evaluated after a step runs a method call in the program, which stepping must not have left a request on
  await evaluate('result * 100', '100')
  check('the Debug Console evaluates an expression after a step', true)

  // Step Out returns to the caller
  await toolbar.locator('.codicon-debug-step-out').click()
  await topFrameIs('Robot.robotPeriodic(')
  check('Step Out returns to robotPeriodic', true)

  // Continue runs on to the next period, which stops at the breakpoint again with the next tick
  await toolbar.locator('.codicon-debug-continue').click()
  await topFrameIs('Robot.robotPeriodic(')
  await evaluate('aTicks', '2')
  check('Continue resumes the program, which stops at the breakpoint again with the next tick', true)

  // Each JVM is a hidden frame: the compiler's, the language server's and the robot program's, which goes with the program
  const jvms = () => page.evaluate(() => document.querySelectorAll('iframe[aria-hidden="true"]').length)
  // A function breakpoint stops the program when the method is entered, which java-debug asks the VM for as method entry events
  const breakpointsHeader = page.locator('.pane-header', { hasText: /^Breakpoints/ }).first()
  await breakpointsHeader.hover()
  await breakpointsHeader.locator('.action-label[aria-label*="Function Breakpoint"]').click({ timeout: 15_000 })
  await page.locator('.debug-pane input:focus').waitFor({ timeout: 15_000 })
  await page.keyboard.type('first.robot.Robot#square')
  await page.keyboard.press('Enter')
  await page.locator('.debug-pane .monaco-list-row', { hasText: 'first.robot.Robot#square' }).first().waitFor({ timeout: 30_000 })
  // The breakpoint reaches the VM a moment after it is added, so a Continue before that stops at the line breakpoint again
  // in the next period. Each period calls square, so the function breakpoint stops the program once it is in.
  for (let attempt = 0; attempt < 30 && !(await frames()).startsWith('Robot.square('); attempt++) {
    // A running program shows Pause instead of Continue
    if ((await toolbar.locator('.codicon-debug-continue').count()) > 0) await toolbar.locator('.codicon-debug-continue').click()
    await page.waitForTimeout(1_500)
  }
  await topFrameIs('Robot.square(')
  await showLocals()
  await variable('n').waitFor({ timeout: 60_000 })
  const tick = Number(/^n = (\d+)$/.exec(await value('n'))?.[1])
  check('a function breakpoint stops the program in the method', tick >= 2 && /PAUSED ON FUNCTION BREAKPOINT/i.test(await panes()), `${await value('n')}, ${await frames()}`)

  // Hot code replace applies an edited method body to the running program: the toolbar button redefines the class, java-debug
  // pops the frame of the method and enters it again, and the new code runs
  const hotCodeReplace = toolbar.locator('.action-label[aria-label*="Hot Code Replace"]')
  const editLine = async (line, text) => {
    await page.locator('.editor-instance .monaco-editor').first().click()
    await goToLine(`${line}:1`)
    await page.keyboard.press('Shift+End')
    await page.keyboard.type(text)
    await page.keyboard.press('Control+S')
  }
  const mark = (text) => page.evaluate((t) => console.log(`[diag ${(performance.now() / 1000).toFixed(2)}] TEST ${t}`), text)
  await mark('typing edit')
  await editLine(9, '    int result = n * n + 1000;')
  await mark('saved (Control+S sent)')
  // One press once the save is written, while the language server may still be building the file
  await page.locator('.tab.active.dirty').waitFor({ state: 'detached', timeout: 30_000 })
  await mark('tab no longer dirty, pressing')
  const pressed = Date.now()
  await hotCodeReplace.click({ timeout: 60_000 })
  const reloaded = page.locator('.statusbar-item', { hasText: /changed class.* reloaded/ })
  // As on the desktop, a class built by ecj can leave obsolete methods: the warning comes with the replaced class
  const obsolete = page.locator('.notification-toast', { hasText: /Hot code replace failed - .*obsolete methods/ })
  const noChanges = page.locator('.notification-toast', { hasText: 'Cannot find any changed classes' })
  const outcome = await reloaded.or(obsolete).or(noChanges).first().waitFor({ timeout: 120_000 }).then(
    async () => ((await reloaded.count()) > 0 ? 'reloaded' : (await obsolete.count()) > 0 ? 'obsolete methods' : 'no changed classes'),
    () => 'no result'
  )
  await mark(`first press outcome: ${outcome}`)
  if (outcome === 'no changed classes') {
    await noChanges.hover().catch(() => undefined)
    await noChanges.locator('.codicon-notifications-clear, .codicon-close').first().click({ timeout: 5_000 }).catch(() => undefined)
    await page.waitForTimeout(20_000)
    await mark('second press')
    await hotCodeReplace.click({ timeout: 60_000 })
    const second = await reloaded.or(obsolete).or(noChanges).first().waitFor({ timeout: 120_000 }).then(
      async () => ((await reloaded.count()) > 0 ? 'reloaded' : (await obsolete.count()) > 0 ? 'obsolete methods' : 'no changed classes'),
      () => 'no result'
    )
    await mark(`second press outcome: ${second}`)
    if (second === 'obsolete methods') await obsolete.locator('.monaco-button', { hasText: /^No$/ }).first().click()
  }
  if (outcome === 'obsolete methods') await obsolete.locator('.monaco-button', { hasText: /^No$/ }).first().click()
  check('one hot code replace press after a save replaces the class', outcome === 'reloaded' || outcome === 'obsolete methods', `${outcome}, ${seconds(pressed)}`)
  await topFrameIs('Robot.square(')
  await page.waitForTimeout(1_000)
  await toolbar.locator('.codicon-debug-step-over').click()
  await variable('result').waitFor({ timeout: 60_000 })
  for (let i = 0; i < 20 && (await value('result')) === 'result = 0'; i++) await page.waitForTimeout(250)
  check('hot code replace runs the edited method body', (await value('result')) === `result = ${tick * tick + 1000}`, `${await value('result')}, ${await frames()}`)

  // A data breakpoint stops the program when a field is written, which java-debug asks the VM for as field watchpoints
  await variable('this').click()
  // The fields of the robot are sorted by name, and aTicks is the first
  await variable('aTicks').waitFor({ timeout: 60_000 })
  await variable('aTicks').click({ button: 'right' })
  await chooseMenuItem('Break on Value Change')
  const dataRow = page.locator('.debug-pane .monaco-list-row', { has: page.locator('.codicon-debug-breakpoint-data') }).first()
  await dataRow.waitFor({ timeout: 30_000 })
  await toolbar.locator('.codicon-debug-continue').click()
  await topFrameIs('Robot.robotPeriodic(')
  check('a data breakpoint stops the program when the field is written', /PAUSED ON DATA BREAKPOINT/i.test(await panes()), await frames())
  await page.screenshot({ path: join(results, 'java-debug-data.png') })
  await toolbar.locator('.codicon-debug-step-over').click()
  await evaluate('aTicks', String(tick + 1))
  check('the Debug Console shows the new value of the field after the write', true)
  await dataRow.click({ button: 'right' })
  await chooseMenuItem(/^Remove .*Breakpoint/)
  await dataRow.waitFor({ state: 'detached', timeout: 15_000 })

  // Restart Frame pops the frame of robotPeriodic and enters it again, so the program is back at the first line of the method
  await showFrames()
  await page.locator('.debug-pane .monaco-list-row', { hasText: /^Robot\.robotPeriodic\(/ }).first().click({ button: 'right' })
  await chooseMenuItem('Restart Frame')
  let restarted = ''
  for (let i = 0; i < 40 && !/^Robot\.robotPeriodic\(\) Robot\.java 15:/.test(restarted); i++) {
    await page.waitForTimeout(500)
    restarted = await frames()
  }
  check('Restart Frame returns to the first line of the method', /^Robot\.robotPeriodic\(\) Robot\.java 15:/.test(restarted), restarted)

  // Restart stops the robot program and runs Debug Robot Code again: the new program starts at tick 1, and the function
  // breakpoint, which the workbench sets again, stops it in square on the way
  const programs = await jvms()
  await toolbar.locator('.codicon-debug-restart').click()
  await topFrameIs('Robot.robotPeriodic(')
  await evaluate('aTicks + 1000', '1001')
  check('Restart runs the robot program again, from its first tick', true, `${programs} JVMs before, ${await jvms()} after`)
  check('Restart starts one robot program, not two', (await jvms()) === programs, `${programs} before, ${await jvms()} after`)

  // Disconnect, which is Stop for an attached session, ends the session and the robot program
  const before = await jvms()
  await toolbar.locator('.codicon-debug-disconnect').click()
  await toolbar.waitFor({ state: 'hidden', timeout: 60_000 })
  check('Disconnect ends the debug session', true)
  await page.waitForFunction((count) => document.querySelectorAll('iframe[aria-hidden="true"]').length < count, before, { timeout: 60_000, polling: 500 })
  check('Disconnect stops the robot program', true, `${before} JVMs before, ${await jvms()} after`)
} catch (error) {
  failures.push(String(error))
  console.log(`FAIL ${error instanceof Error ? error.stack : error}`)
  await page.screenshot({ path: join(results, 'java-debug-failure.png') }).catch(() => undefined)
}

const real = errors.filter((e) => !/Failed to load resource|favicon|ERR_|net::/.test(e))
if (real.length > 0) console.log(`page errors:\n${real.slice(0, 10).join('\n')}`)
await browser.close()
await server?.close()
if (failures.length > 0) {
  console.log(`${failures.length} failed`)
  process.exit(1)
}
console.log('java debug ok')
