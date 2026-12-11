# frc-dev-wasm

An FRC robot code development environment that runs in the browser. Edit a
WPILib Java project in a VS Code workbench, compile it with javac, and run it
in simulation, without installing anything. The app is a static site, so all
of this runs client-side.

Status: alpha. Expect rough edges, and report what breaks. Java only. WPILib 2026 is the default
season, and the newest WPILib 2027 alpha is offered too.

![WPILib 2027's SimpleDifferentialDriveSimulation example in Chromium: Robot.java, a ./gradlew build in the FRC Shell, the Sim GUI with the robot on the field, and Glass showing its pose](docs/images/simulation.png)

## Using it

Open [frcdev.project516.dev](https://frcdev.project516.dev) in a Chromium browser (Chrome, Edge or a Chromebook). It opens a VS Code workbench with the WPILib
extension. From the command palette (Ctrl+Shift+P):

- **WPILib: Create a new project** from a template or example, or clone a team repository with **Git: Clone**.
- **WPILib: Build Robot Code** compiles it, with javac's own errors.
- **WPILib: Simulate Robot Code** runs it, with the WPILib Sim GUI in a panel.
- **WPILib: Start Tool** opens Glass, OutlineViewer, AdvantageScope, Elastic, SmartDashboard and the other tools.

A link opens a team repository directly: `https://frcdev.project516.dev/?github=owner/repo` asks to clone it
and opens it, as vscode.dev/github/owner/repo does.

Projects stay in your browser's storage. Push them to GitHub, or use **WPILib: Export Project as Zip** to keep a
copy. For projects in the browser, all git traffic, including a GitHub token, passes through a proxy because
GitHub sends no CORS headers for git. By default that is the project's own proxy (`packages/proxy`). To avoid
it, [deploy your own](docs/user/proxy.md) and set `wpilib.vendorProxy` to its address, which moves git, GitHub sign-in and vendor
library downloads to it. See [git remotes](docs/user/git.md).
See [known limits](docs/user/known-limits.md) for what does not work yet, and [Copilot](docs/user/copilot.md) for
GitHub Copilot chat.

That site follows releases. [frcdev-nightly.project516.dev](https://frcdev-nightly.project516.dev) is built from
`master` after every merge, to try a fix before it is released. It can break, and Help: About shows its
version with `-nightly`. Each site keeps its own projects in browser storage.

## Development

Requirements: Node 26 or newer and pnpm. No Java install is needed: `pnpm fetch-deps` downloads each season's JDK.

```sh
pnpm install
pnpm build:all   # every part of the site
pnpm dev         # dev server
pnpm preview     # serve the build in apps/ide/dist
```

`pnpm build:all` runs separate builds (the Java shim, the WPILib tools, git, the terminal's coreutils, the bundled
extensions), and each skips work whose inputs did not change. The steps, their requirements and version bumps are in
[building](docs/operations/building.md).

To make a change, read [AGENTS.md](AGENTS.md) for the principles and where code lives, run `pnpm lint` and the
checks in [testing](docs/internals/testing.md), and open a pull request that follows
[the template](.github/pull_request_template.md). Releases and deploys are in
[release](docs/operations/release.md).

## License

GNU Affero General Public License v3.0, see [LICENSE](LICENSE).

## Third-party software

- Java runs on [CheerpJ](https://cheerpj.com) by Leaning Technologies, loaded
  from its CDN under the CheerpJ Community License, for WPILib 2026 projects.
  WPILib 2027 projects run on [java-web](https://github.com/Project516/java-web)
  (AGPL-3.0).
- [WPILib](https://github.com/wpilibsuite/allwpilib) jars, templates and
  examples are BSD-3-Clause licensed.
- Vendor libraries (CTRE, REV and others) are not hosted here. Your browser
  downloads each jar from the vendor, directly or through the CORS proxy in
  `packages/proxy`, and rewrites its native methods on your device. The
  rewrite uses [ASM](https://asm.ow2.io) (BSD-3-Clause).
- The in-browser compiler is javac from OpenJDK (GPLv2 with the Classpath
  Exception), the one each JVM brings: OpenJDK 17 in CheerpJ for 2026, and the
  OpenJDK 25 of java-web's JDK image ([Eclipse Temurin](https://adoptium.net)
  build) for 2027.
- Glass, OutlineViewer, DataLogTool, SysId and the Simulation GUI (`halsim_gui`) run as WebAssembly built from
  allwpilib (BSD-3-Clause) with
  [Emscripten](https://emscripten.org), [Dear ImGui](https://github.com/ocornut/imgui)
  and [ImPlot](https://github.com/epezent/implot) (MIT). The 2026 build uses GLFW through the
  [emscripten-glfw](https://github.com/pongasoft/emscripten-glfw) port
  (Apache-2.0), the 2027 build [SDL3](https://libsdl.org) (zlib) through Emscripten's port.
- The editor is built on
  [monaco-vscode-api](https://github.com/CodinGame/monaco-vscode-api) (MIT),
  which packages VS Code (MIT).
- The terminal runs [uutils coreutils](https://github.com/uutils/coreutils)
  (MIT) compiled to WebAssembly (WASI preview 1) for `wasm32-wasip1`, with a
  small WASI host written for this project. The binary also contains uutils'
  Rust dependencies, which are permissively licensed (MIT, Apache-2.0 and
  similar). The build uses [Rust](https://www.rust-lang.org) (MIT or Apache-2.0)
  and [binaryen](https://github.com/WebAssembly/binaryen) (Apache-2.0).
  `git` in the terminal is [git](https://git-scm.com) (GPLv2) built to WebAssembly with the patch in
  `packages/git-wasm/patches`. Browsers without the origin private file system use
  [isomorphic-git](https://isomorphic-git.org) (MIT). The shell language is
  [just-bash](https://github.com/vercel-labs/just-bash) (Apache-2.0).
- Source Control and the Clone from GitHub commands are VS Code's own Git, Git Base and GitHub extensions (MIT),
  bundled for the browser at build time.
- The WPILib commands, project creator and vendor dependency view are
  [vscode-wpilib](https://github.com/wpilibsuite/vscode-wpilib) (BSD-3-Clause), the release each season's
  installer ships, built for the browser with small patches in `packages/vscode-wpilib/patches`.
- [Elastic](https://github.com/Gold872/elastic_dashboard) by Gold872 (MIT) is
  a dashboard that "WPILib: Start Tool" opens. The setup script downloads its
  web build.
- [AdvantageScope](https://github.com/Mechanical-Advantage/AdvantageScope) by
  Littleton Robotics (BSD-3-Clause) is built from source as AdvantageScope
  Lite, with the patches in `tools/advantagescope/patches`.
- [RobotBuilder](https://github.com/wpilibsuite/RobotBuilder) by WPILib
  (BSD-3-Clause) runs unmodified in CheerpJ as a "WPILib: Start Tool" tool.
  The setup script downloads its jar from the WPILib Maven repository.
- [SmartDashboard](https://github.com/wpilibsuite/SmartDashboard) by WPILib
  (BSD-3-Clause) runs the same way. Only its NetworkTables native library is
  replaced, by Java code that talks to the page.
