# Extensions

The IDE runs real VS Code extensions where it can: VS Code's Git extensions, the WPILib extension and the Java
extensions. Each is built for the browser from pinned sources with small patches. Node's modules are replaced by
`shims/`, and modules that start processes by `replacements/`. Built-in extensions of the IDE's own handle what only
the browser needs.

## WPILib extension

`packages/vscode-wpilib` builds the release of vscode-wpilib that each season's installer ships. Each season behaves
as its desktop extension does.

- A window loads the extension of the open project's season, or the default season without a project. The season is
  read before the workbench starts (`apps/ide/src/frc/wpilibYear.ts`). Create a New Project asks for the season. For
  the other season it stores `frc-dev-wasm.creatorYear` and reloads, and that season's extension opens its creator.
- The extension calls the IDE through `frcDevWasmWpilib` (`host.d.ts`, set in `apps/ide/src/frc/vscodeWpilib.ts`).
  Gradle command lines run in the FRC Shell in a task terminal, as VS Code runs shell tasks. Simulate runs the robot
  JVM on the jar its Gradle task just built, without a second build.
- There is no C++, deploy or RioLog.
- Its commands need the `isWorkspaceTrusted` context key, which the IDE sets.
- When a pick closes, VS Code hands focus back to the webview that opened it, with a message that can arrive after
  the next pick has opened. That pick loses focus and closes. The 2026 project creator asks three picks in a row,
  so its picks set `ignoreFocusOut` (`patches/2026/browser.patch`).

## Java language support

`packages/vscode-java` builds the Java extensions that the WPILib 2027 installer bundles: Language Support for Java
(with the Eclipse JDT language server), Project Manager for Java and Debugger for Java. JDT LS needs Java 21, so they
run only for seasons on java-web. They are off by default (`wpilib.javaLanguageSupport`) because the server uses over
a gigabyte of memory. `apps/ide/src/java/` asks when a 2027 project's first `.java` file opens.

The server runs in a java-web VM in its own frame (`JdtlsServer` in `packages/runtime/src/jdtls.ts`, launcher in
`packages/java/jdtls`). The traps:

- Equinox finds bundles by listing folders. java-web reads listings only from `java-web.list` files below the
  `listingRoot` the host passes. Every server folder has one, and a Vite plugin writes the site root's.
- java-web must get a 404 for a missing file, so `apps/ide/vite.config.ts` sets `appType: 'mpa'` instead of Vite's
  default fallback to `index.html`.
- There is no Gradle or Maven import. The project is an invisible one, with source paths and libraries from the
  host (a `getJavaConfig` patch).
- The VM keeps its own copy of the project's `.java` files. A message to the server waits until the copies started
  before it are in the VM, and vscode-java names the file of each didOpen, didSave and watched-file event first, so
  the server never reads a file before its copy.
- The server runs no annotation processors. A build writes what they generate to
  `build/generated/sources/annotationProcessor/java/main`, as Gradle does, so errors on generated classes
  (AdvantageKit's `*AutoLogged`, Epilogue's loggers) stay until the first build.
- JDT LS lists its delegate commands once, and a bundle that starts later adds its commands on the server only.
  `build.mjs` writes each extension's commands into its manifest, and the client registers those the server left out.

Patches that exist because the server is slow here:

- Upstream's `java/validateDocument` handler cancels a running validation and then throws before it schedules the
  next one. The canceled validation drops its files, so they show no diagnostics until the next edit. A validation
  takes seconds on java-web, so this is common. The patch keeps the files of a canceled validation queued.
- vscode-java sends `willSaveWaitUntil` only while organize imports or a cleanup runs on save. A busy server can take
  longer than the 1.5 s that VS Code waits for a save participant.

Lombok runs in the server as on the desktop, through vscode-java's `-javaagent`. The host passes the agent to the VM
only when the project has Lombok on its class path, since java-web runs its transformers on every class a Java class
loader defines, Equinox's bundles included.

## Java debugger

Debug Robot Code (2027) debugs the simulation, not a deployed robot.

- The adapter is a bundle in the language server's VM. A patch replaces the extension's TCP adapter with an inline
  one that frames the protocol over `javaWebConnect` (`apps/ide/src/java/dap.ts`).
- The server's VM and the robot VM share a loopback, so the adapter reaches the robot's JDWP port on 127.0.0.1.
- The robot VM gets the JDWP agent only for a debugged run, held until a debugger attaches. A plain simulation is
  unchanged.
- The workbench's debug services load only in a window that started after Java language support was on, to keep
  startup small. Debug Robot Code asks to reload once when the window lacks them.
- From the second attach on, the host stops the robot program and starts it again, so the toolbar's Restart works.
- Hot code replace changes method bodies only, since java-web adds no methods or fields. The replaced class comes
  from ecj and the running one from javac, so a class with lambdas cannot be replaced: they name lambda methods
  differently. Before the replace, the button waits for a save in progress and builds the project.

## Copilot

GitHub Copilot answers in VS Code's own Chat view (`apps/ide/src/copilot/`).

- The real Copilot extension cannot run: GitHub refuses its token exchange for other apps. A built-in extension
  registers the `copilot` language model vendor and one participant per mode, and calls `api.githubcopilot.com` with
  the GitHub sign-in token. GitHub gives tokens of the project's OAuth app only its older models.
- Chat is opt-in, because its services add about a second to startup on a low-end computer.
- VS Code's own terminal tools need a shell process, so the agent's tools are our own, named like Copilot's.
  Commands run in an FRC Shell named Copilot.
- Edits are applied directly, not as chat editing session edits, which never start here.
- OpenCode Zen's free models are off limits: OpenCode serves them only to its own client.
