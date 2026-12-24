// Loaded into test processes with `node --import`. Every browser the tests start then sends its requests for the
// proxy elsewhere:
// - with CI_PROXY_URL, to the same Worker at CI's own address (see docs/user/proxy.md)
// - with TEST_REPOS=<folder>, git requests for a repository that scripts/test-repos.mjs restored there, to desktop git
// Routes a test sets itself, such as mocked sign-in, are added later and take precedence.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const target = process.env.CI_PROXY_URL?.replace(/\/$/, '')
// The folder exists only when a repository was restored
const repos = process.env.TEST_REPOS && existsSync(process.env.TEST_REPOS) ? resolve(process.env.TEST_REPOS) : undefined
if (target || repos) {
  const require = createRequire(new URL('../apps/ide/package.json', import.meta.url))
  const { chromium } = require('playwright-core')
  const PROXY = 'https://frc-proxy.project516.dev'
  // The browser fetches the rewritten URL itself, so large git packs never pass through this process
  // A failed reroute fails the request, so the test sees an error instead of waiting
  const reroute = (route) =>
    route.continue({ url: target + route.request().url().slice(PROXY.length) }).catch((error) => {
      console.error(`ci-proxy: ${error.message}`)
      return route.abort('failed').catch((abortError) => console.error(`ci-proxy: abort: ${abortError.message}`))
    })

  const GIT = /^\/git\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?(\/info\/refs|\/git-upload-pack)$/
  const serveRestored = async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const [, repo, endpoint] = GIT.exec(url.pathname) ?? []
    if (!repo || !existsSync(join(repos, repo, 'HEAD'))) return route.fallback()
    const headers = request.headers()
    const input = request.postDataBuffer() ?? Buffer.alloc(0)
    const git = spawnSync('git', ['http-backend'], {
      input,
      maxBuffer: Infinity,
      env: {
        PATH: process.env.PATH,
        GIT_PROJECT_ROOT: repos,
        GIT_HTTP_EXPORT_ALL: '1',
        REQUEST_METHOD: request.method(),
        PATH_INFO: `/${repo}${endpoint}`,
        QUERY_STRING: url.search.slice(1),
        CONTENT_TYPE: headers['content-type'] ?? '',
        CONTENT_LENGTH: String(input.length),
        GIT_PROTOCOL: headers['git-protocol'] ?? ''
      }
    })
    const end = git.stdout?.indexOf('\r\n\r\n') ?? -1
    if (end < 0) {
      console.error(`ci-proxy: git http-backend: ${git.error?.message ?? git.stderr}`)
      return route.abort('failed')
    }
    const head = Object.fromEntries(git.stdout.subarray(0, end).toString('latin1').split('\r\n').map((line) => line.split(': ')))
    console.log(`ci-proxy: ${request.method()} ${repo}${endpoint} from the backup`)
    return route.fulfill({
      status: parseInt(head.Status ?? '200', 10),
      headers: { 'content-type': head['Content-Type'] ?? 'text/plain', 'access-control-allow-origin': '*' },
      body: git.stdout.subarray(end + 4)
    })
  }

  const withRoute = async (context) => {
    if (target) await context.route(`${PROXY}/**`, reroute)
    if (repos) await context.route(`${PROXY}/git/**`, (route) => serveRestored(route).catch((error) => console.error(`ci-proxy: ${error.message}`)))
    return context
  }

  const launch = chromium.launch.bind(chromium)
  chromium.launch = async (...args) => {
    const browser = await launch(...args)
    const newContext = browser.newContext.bind(browser)
    browser.newContext = async (...options) => withRoute(await newContext(...options))
    return browser
  }
  const launchPersistent = chromium.launchPersistentContext.bind(chromium)
  chromium.launchPersistentContext = async (...args) => withRoute(await launchPersistent(...args))
}
