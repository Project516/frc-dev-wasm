# git and the FRC Shell

## git in WebAssembly

`packages/git-wasm` is git itself, built with Emscripten. The browser has no processes, so a child command (stash
and merge start several) runs in a new instance created synchronously while its parent waits. All instances share
one in-memory file system (`src/host.mjs`). A child whose input is a file, such as the pack that index-pack reads
during a clone, opens that file itself instead of getting a copy.

The terminal's `git` runs in a worker (`apps/ide/src/git/wasm/`):

- On projects in the origin private file system, the worker opens every file of the repository with a synchronous
  access handle before a command, and writes back what changed afterwards. The files stay open for the next command
  in the same repository.
- A file open in the worker cannot be written from the page. So writes from the page wait while a command runs
  (`OpfsFileSystemProvider.exclusive`), and first ask the worker to close the files they write (`releaseFiles`).
  The next command opens only what changed. A write above the repository, or to many paths at once, closes every
  file.
- Folders opened from disk have no synchronous access handles. There git reads File snapshots with `FileReaderSync`,
  and opens the files again for each command, since they can change outside the browser.
- Browsers without the origin private file system use isomorphic-git (`apps/ide/src/git/cli.ts`) and the IDE's own
  Source Control.

Remotes are reached with synchronous HTTP through a CORS proxy, by a stand-in for git-remote-https in
`src/pre.js`. Fetches use protocol v2. A push runs send-pack in stateless RPC mode, as git-remote-https does.

Every request goes through the proxy: the project's own by default, or the one `git.corsProxy` or
`wpilib.vendorProxy` names. A saved GitHub token is sent only on requests to github.com, but it passes through the
proxy too. When GitHub refuses a request and no token is saved, the IDE signs in and runs the command again.

## VS Code's Git extensions

`packages/vscode-git` bundles VS Code's own Git, Git Base and GitHub extensions, from the VS Code commit the
workbench is built from. Their `child_process` shim starts git through `frcDevWasmGit`
(`apps/ide/src/git/vscodeGit.ts`).

- Clones go into `/workspace` and open in place. A link with `?github=owner/repo`
  (`apps/ide/src/frc/githubLink.ts`) asks, then clones the same way.
- The IDE grants workspace trust requests (`apps/ide/src/workspaceTrust.ts`), since the extension opens only trusted
  repositories.
- The GitHub extension signs in through a `github` authentication provider the IDE registers
  (`apps/ide/src/git/githubSessions.ts`), backed by the same token that `gh` and git use. Its API calls go through
  the workbench's GitHub service, so the bundle leaves `@vscode/internal-github` external.

## FRC Shell

The terminal is a bash interpreter in TypeScript (just-bash) behind a `vscode.Pseudoterminal`. Commands are
just-bash's own, uutils coreutils built for WASI (`coreutils.ts`, `wasi.ts`), `tar`, `git`, `./gradlew` and `gh`.

- just-bash runs one script at a time, forgets everything after it, and returns the output when the script ends.
  `shell.ts` carries variables, the working directory, functions, aliases and options from one line to the next.
- `rewrite.ts` edits each parsed line. Error output is merged into the output where both go to the terminal, so
  they keep their order. Commands that print as they go (`./gradlew`, git, uutils) are renamed to a copy that writes
  to the terminal, and such a statement runs as a script of its own. Output inside a pipe, `$( )` or a function
  still arrives when it ends.
- wasi-libc resolves every path against `/`, so the WASI host exposes the working directory as `/`, and
  `relativizeArgs` rewrites absolute operands.
- `std::fs::canonicalize` is unsupported on WASI, so the shell does `cp -r`, `mv` and `rm -r` itself
  (`fileops.ts`). Moving and deleting trees go straight to `workspace.fs`, not through a snapshot.
- A uutils command that reaches the output cap is stopped and its output dropped, so `yes > f` leaves an empty
  file.
- Background jobs (`&` runs in the foreground), `trap` and programs that read typed input are not available.
- Node tests load several terminal files directly (`tests/coreutils.mjs`, `fileops.mjs`, `shell.mjs`). Those files
  cannot import VS Code or use TypeScript syntax that Node's type stripping rejects. The tests fail when they do.

## gh

`gh` is not the real GitHub CLI. Its Go build is 75 MB of WebAssembly and did not get to run `gh api` on a low-end
browser. `ghcli.ts` implements a few commands over `api.github.com`, which allows CORS, with gh's non-TTY output
format. Keep it small: add a command when someone needs it.

The token is the one `git push` uses, in VS Code secret storage, which the IDE keeps in `localStorage` as VS Code's
web build does. Signing in uses GitHub's device flow through the proxy (`github.com/login` has no CORS), or asks for
a personal access token when the proxy has no sign-in route.
