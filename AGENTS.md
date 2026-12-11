# frc-dev-wasm

A development and learning environment for FRC robot code that runs in a web browser. A VS Code workbench edits a
WPILib Java project, javac compiles it, and the robot program runs in simulation, all in the page. There is no
backend: the app is a static site. The only server-side piece is a small CORS proxy (`packages/proxy`).

It supports WPILib 2026 and 2027 side by side. 2026 runs on CheerpJ (Java 17) and 2027 on java-web (Java 25). A
project runs with the season of its GradleRIO plugin. 2027 is the priority: 2026 is removed once 2027 is stable, so
spend tests and CI time on 2027 first. C++ comes later.

## What we keep

1. **Runs on low-end hardware.** An inexpensive laptop with a browser must be able to edit, build and simulate.
   Prefer lazy loading and small downloads over features that need everything up front.
2. **Any robot project of a supported season.** Prefer general mechanisms (GradleRIO conventions, the vendor
   marketplace, generic native shims) over fixes for one team's project.
3. **Behaves like the desktop WPILib tools.** Same project layout, templates, javac diagnostics and HAL simulation
   semantics. When in doubt, match what GradleRIO and the WPILib VS Code extension do, and run the real component
   (git, VS Code's extensions, halsim_gui) before writing an imitation.
4. **The real WPILib Java API.** User code compiles against the unmodified WPILib jars. Only JNI classes are
   replaced.
5. **Static and self-hostable.** Everything except the CheerpJ runtime and vendor libraries is served from this
   site. The CheerpJ community license allows loading it only from its CDN. Vendor jars (CTRE, REV and others) may
   not be redistributed, so the user's browser downloads and transforms them.
6. **Feels like opening VS Code.** The page loads straight into the workbench and downloads run in the background.
   FRC features use stock VS Code surfaces: commands, the status bar, notifications, the terminal and editor tabs.
   No custom landing pages or dashboards.
7. **One robot project per window.** The workbench folder is the project. Create, clone and import open the new
   folder, which reloads the page.
8. **Simple code.** No speculative abstractions.

## Terminology

Domain terms (season, shim, bridge, robot JVM, HAL mirror, FRC Shell, snapshot): [glossary](docs/internals/glossary.md).

## The ways to hurt yourself

1. **Running heavy work in parallel.** The project must stay buildable on machines with little memory. Run builds
   and browser tests one at a time, close the headless browser when a test ends, and never use docker or container
   builds.
2. **Killing by pattern.** Kill processes by PID, never with `pkill -f`: it matches your own shell.
3. **Redistributing what we may not.** Never serve vendor jars or a copy of the CheerpJ runtime from the site.
4. **Widening the proxy.** Requests through `packages/proxy` carry users' GitHub tokens. It forwards allowlisted
   repositories and endpoints only. Keep it that way.

## Hit every season

The most common miss is a change that works for one season or one storage mode and is missing in the other.

- **Seasons.** The shim, the WPILib tools and the WPILib extension have one tree per season (`shim/` and
  `shim-2027/`, `src/` and `src/2027/`, `patches/2026/` and `patches/2027/`). A fix in one usually needs the other.
- **Storage.** Projects live in the origin private file system, in IndexedDB where the page cannot write to it, or
  in a folder opened from disk. git, the terminal and the build must work on all three.
- **Entry points.** A WPILib command and its `./gradlew` task in the FRC Shell run the same services. Fix both paths.
- **Docs.** Check whether the change makes [known limits](docs/user/known-limits.md) or an internal doc wrong.

## Verifying

- Before you push, run `pnpm lint` and the type checks and Node tests of the `checks` job in
  `.github/workflows/ci.yml`. They need no built runtime.
- Browser and Java suites need the built runtime (`pnpm build:all`, see
  [building](docs/operations/building.md)). `bash scripts/ci-suites.sh <group>` runs one CI group locally, one
  suite at a time. Read [testing](docs/internals/testing.md) before you write or change a test.
- Proof of a fix is not automatically a permanent test. Keep a new test only when it guards behavior that types,
  lint and the existing suites miss.

## Pull requests

- Titles and commit messages follow Conventional Commits: `type(scope): summary`, for example
  `fix(proxy): refuse git hosts that are addresses`. Pull requests are squash-merged, so the title becomes the
  commit on `master`.
- Types: `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`. The scope is the package or area
  (`ide`, `runtime`, `java`, `shim`, `proxy`, `git-wasm`, `vscode-git`, `vscode-wpilib`, `vscode-java`,
  `wpigui-tools`, `java-web`, `terminal`, `copilot`, `deps`). The summary is one short imperative sentence, lower
  case, no period.
- A breaking change for users or self-hosters (a removed setting, a proxy route that changes) gets a `!` after the
  type, and the body says what to do.
- The description follows [the template](.github/pull_request_template.md).
- Releases: [release](docs/operations/release.md).

## Documentation

Most code changes do not need a doc change. Agents can read the code.

- `docs/internals/` holds decisions and their reasons, constraints that span packages, and traps that are hard to
  find from the source. Before adding a paragraph, ask what a maintainer would get wrong without it. If reading the
  code answers the question, leave it out.
- Do not list fields, constants, versions or timeouts, narrate control flow, keep file catalogs, or append PR
  summaries. They drift.
- A local reason goes in a short comment next to the code. Use an internal doc when the reason crosses packages.
- When a documented decision changes, rewrite or remove the text. Do not append the new behavior after the old.
- `docs/user/` helps users and self-hosters do things in the shipped product, without contributor tooling.
- `docs/operations/` holds maintainer runbooks: building, version bumps, releases.

## Where code lives

- `apps/ide`: the static site. A Vite app on `@codingame/monaco-vscode-api` with a built-in FRC extension that runs
  in the page's extension host, so it can call the JVMs directly. The FRC Shell is in `src/frc/terminal`, Copilot in
  `src/copilot`, Java language support in `src/java`, git glue in `src/git`.
- `packages/runtime`: TypeScript host for the JVMs. Compile, robot and test JVMs, Swing tools, bridge natives, the
  NT4 server, vendor and Maven library downloads, and the reading of `build.gradle`.
- `packages/java`: Java that runs in the browser JVMs. The shim of each season, vendor `Impl` classes, the
  `NativeStubber` transform, OpenCV natives, the compile driver, the JUnit launcher, the bridge, SmartDashboard's
  NetworkTables client and the language server launcher.
- `packages/wpigui-tools`: WPILib's ImGui tools (Glass, OutlineViewer, DataLogTool, SysId, the Sim GUI) built from
  allwpilib C++ to WebAssembly with Emscripten, once per season.
- `packages/git-wasm`: git built to WebAssembly.
- `packages/vscode-git`, `packages/vscode-wpilib`, `packages/vscode-java`: VS Code's Git extensions, the WPILib
  extension and the Java extensions, built for the browser from pinned sources with small patches.
- `packages/java-web`: builds java-web, the 2027 JVM, from a pinned commit.
- `packages/proxy`: the Cloudflare Worker CORS proxy.
- `scripts/`: dependency download (`fetch-deps.mjs`), the terminal build, CI helpers and the lint.

### Internal docs by area

Read the matching doc before changing code in that area.

| Area | Read first |
| --- | --- |
| JVMs, builds, vendor libraries, JUnit | [runtime.md](docs/internals/runtime.md) |
| Messages between Java and the page | [bridge-protocol.md](docs/internals/bridge-protocol.md) |
| Sim GUI, WPILib tools, NetworkTables | [simulation.md](docs/internals/simulation.md) |
| git, the FRC Shell, `gh` | [git-and-terminal.md](docs/internals/git-and-terminal.md) |
| WPILib and Java extensions, debugger, Copilot | [extensions.md](docs/internals/extensions.md) |
| Tests and CI | [testing.md](docs/internals/testing.md) |
| Building parts, version bumps | [building.md](docs/operations/building.md) |
| Releases and deploys | [release.md](docs/operations/release.md) |
