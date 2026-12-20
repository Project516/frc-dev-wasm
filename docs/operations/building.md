# Building

`pnpm build:all` builds every part of the site. Each step skips work whose inputs did not change, so later runs are
fast. Outputs go to `.cache/` and `apps/ide/public/runtime/`, both ignored by git. `scripts/check-dist.sh` refuses a
site that lacks a separately built part.

Requirements: Node 26 or newer, pnpm, and `git`, `tar`, `python3` and a C linker (gcc or clang) on the host. No JDK
is needed: `pnpm fetch-deps` downloads each season's into `.cache/jdk/`.

| Step | What it builds | Notes |
| --- | --- | --- |
| `pnpm fetch-deps` | WPILib jars, templates, examples, vendordep descriptions, JDKs, Elastic, RobotBuilder, SmartDashboard | `--year <y>` for one season |
| `pnpm build:java` | shim, tools and JUnit jars, `vendor/transform.json` | `--year <y>` for one season |
| `pnpm build:advantagescope` | AdvantageScope Lite | needs npm, takes about 2 GB of memory |
| `pnpm build:terminal` | uutils coreutils for WASI | installs Rust into `.cache/rust`; `TERMINAL_JOBS=N` |
| `pnpm build:git` | git | without it the terminal uses isomorphic-git; `GIT_JOBS=N` |
| `pnpm build:vscode-git`, `build:vscode-wpilib`, `build:vscode-java` | the bundled extensions | fetch upstream sources with git |
| `pnpm build:java-web` | java-web | downloads two Temurin JDKs, deleted afterwards |
| `pnpm build:wpigui-tools` | Glass, OutlineViewer, DataLogTool, SysId, Sim GUI | installs emsdk into `.cache/`; `--year`, `--jobs N` or `WPIGUI_JOBS=N` |
| `pnpm build` | the static site in `apps/ide/dist` | `BASE_PATH=/sub/path/` to host under a subpath |

For `pnpm dev`, `fetch-deps`, `build:java` and `build:vscode-wpilib` (which provides the WPILib commands) are the
minimum. The other steps add the parts named in the table: without them the Sim GUI and tools do not open,
coreutils commands report the missing binary, and git falls back to isomorphic-git.

The first build of the WPILib tools, git and the terminal takes a long time. They use a lot of memory, so build one
at a time on a small machine.

Each built WPILib tool has a `source.txt` with a hash of the sources its build reads. `pnpm build` and
`check-dist.sh` stop when the hash differs from the sources, so rebuild the tools after you change
`packages/wpigui-tools`.

## Version bumps

- **WPILib.** `node scripts/diff-natives.mjs <old-jar-dir> <new-jar-dir>` lists the native methods a release adds or
  removes, so the shim can follow. `node packages/java/build.mjs --year <y>` then prints how many natives have an
  Impl.
- **Installer pins.** At each WPILib release, match the versions in the WPILib installer's
  [`scripts/versions.gradle`](https://github.com/wpilibsuite/WPILibInstaller-Avalonia/blob/main/scripts/versions.gradle):
  the Java extensions (`packages/vscode-java/build.mjs`), AdvantageScope, Elastic and the season's JDK. Ignore its
  `vsCodeVersion`: the workbench's VS Code comes from `@codingame/monaco-vscode-api`, which Renovate updates.
- **vscode-wpilib.** Each season's version, commit and vsix checksum are pinned in
  `packages/vscode-wpilib/build.mjs`. Update all three, and check that `patches/<year>/` still applies.
- **Lombok.** The site serves a lombok jar with upstream's fix for `@ExtensionMethod` (projectlombok/lombok#4103),
  which makes builds quadratic without it. `scripts/patch-lombok.mjs` recompiles one class with
  `scripts/lombok/lombok-<version>-extension-method.patch`. On a lombok bump, `fetch-deps` fails until the patch is
  made for the new version, or, once a release has the fix, the step is removed.
- **java-web.** Change `COMMIT` in `packages/java-web/build.mjs`, then run the tests named in
  [runtime.md](../internals/runtime.md#two-jvms).
