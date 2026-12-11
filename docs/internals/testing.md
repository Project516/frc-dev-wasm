# Testing

## Kinds of tests

- **Node tests** need no built runtime: the type checks, `packages/runtime/test/*.mjs`, the proxy, the terminal's
  Node tests and others. CI's `checks` job lists them.
- **Java tests** run the shim on the desktop JDK of each season: `pnpm --filter @frc-dev-wasm/java test`, with
  `--year 2027` for one season and a class name filter as the last argument. Every `public static void test*()` in a
  `*Test` class runs.
- **Browser suites** (`apps/ide/tests`, `packages/*/test`) drive the real IDE in headless Chromium against the built
  runtime. They need `pnpm build:all` first.
- **Team suites** (`test:teams2026`, `test:teams2027`) clone real team projects at pinned commits and report each
  stage on its own. Known gaps print as expected failures; `TEAMS_STRICT=1` fails on them. `TEAMS_HAR=<folder>`
  records and replays the network, `TEAMS_REPOS` picks repos, `TEAMS_JOBS` runs several at a time.

## Rules for browser tests

- Use `playwright-core` with a Chromium that is already installed. Never download browsers in a script (the lint
  checks this).
- Before typing into a VS Code input box, wait for `quickInputReady` (`apps/ide/tests/quickInput.mjs`): keys sent
  before the box has focus are lost. Open the command palette with `enterCommand`, which sets the title on the
  palette's input instead of typing it.
- Suites that run at the same time must not share files or fixed ports.
- Close the browser when a test ends. Run one browser suite at a time on a machine with little memory; the
  wpigui-tools and Java language server suites use the most.
- `SMOKE_CPU_THROTTLE=10` slows the page of `test:smoke` tenfold, as a low-end computer does, to bring out races
  between the workbench, webviews and the extension host.

## CI

`.github/workflows/ci.yml` runs the `checks` job on pull requests and pushes to `master`, and the browser and Java suites on
pull requests, in parallel groups (`scripts/ci-suites.sh`). Branch protection requires only the job named `ci`,
which passes when the checks and every suite group passed or were skipped. Renovate merges its non-major updates once
it passes.

- `scripts/ci-changes.sh` picks the groups from the changed files. A file that no rule names runs every group, so a
  new folder is tested until it gets a rule.
- On CI a group's lanes run at the same time. Elsewhere they run one after another, so a low-memory machine runs
  one browser at a time.
- A suite that fails runs once more, since browser suites have timing failures on a loaded runner. A pass on the
  second try is reported as a warning. A suite that keeps needing it has a flaky test to fix or delete.
- The `teams` group reports without failing the run, because it depends on outside servers.
- Suites for 2026 alone (RobotBuilder, SmartDashboard, the runtime scenarios, 2026 team projects) run by hand.
- CI reaches the proxy at an address kept in a secret (`scripts/ci-proxy.mjs`). Pull requests from forks get no
  secrets, so their clones and vendor downloads can fail.
