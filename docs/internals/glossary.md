# Glossary

- **Season** (also year): a WPILib release line, such as 2026. Each has its own runtime folder
  (`runtime/<year>/`), shim and tools jars, JDK and vendor index. A project's season is the year its GradleRIO
  plugin version starts with (`gradleRioYear`). The site serves only the newest pre-release of a season. A project
  on another one builds with it, with a warning that names both versions.
- **CheerpJ**: the browser JVM of 2026 (Java 17), loaded from Leaning Technologies' CDN.
- **java-web**: the browser JVM of 2027 (Java 25), a separate project built here from a pinned commit. It offers
  CheerpJ's API (`cheerpjInit`, `cheerpjRunLibrary`, natives), so `Jvm` drives both.
- **Robot JVM, compile JVM, test JVM**: separate JVM instances, each in its own same-origin iframe. Stopping a robot
  program removes its iframe.
- **Shim**: the jar of pure-Java replacements for WPILib's JNI classes (`packages/java/shim` and `shim-2027`). It
  comes ahead of the WPILib jars on the classpath.
- **Impl class**: a Java implementation of native methods, named
  `dev.project516.frcdevwasm.shim.<package>.<Class>Impl`. For WPILib, `<package>` is the package without
  `edu.wpi.first.` (2026) or `org.wpilib.` (2027). For vendors it is the package without its `com.` or `org.`
  prefix, under `shim.vendor`.
- **NativeStubber**: the bytecode transform that makes a vendor jar run without native code. Each native method
  calls the matching static Impl method, or returns a default.
- **Bridge**: the two native methods (`Bridge.send`, `Bridge.receive`) that carry JSON between Java and the page.
  See [bridge-protocol.md](bridge-protocol.md).
- **Sim GUI**: WPILib's `halsim_gui` compiled to WebAssembly, in a workbench panel. It closes when the robot
  program ends, as the desktop window does.
- **HAL mirror**: the real HAL simulation compiled into the Sim GUI. The robot's halsim_ws messages are applied to
  it, and the inputs the GUI changes go back as messages. The Java shim stays the authority.
- **FRC Shell**: the default terminal profile. A bash interpreter in TypeScript (just-bash) on the workspace files,
  not a program in a JVM.
- **Snapshot**: how a WASI command sees files. Before a coreutils command runs, the files it can touch are copied
  into an in-memory tree, and its changes are written back afterwards. A stub is a file loaded as name and size
  only, for commands that never read contents.
- **Open project**: the workbench folder. Projects in the browser are folders under `/workspace` in the origin
  private file system, or in IndexedDB where the page cannot write to it.
- **JVM mounts**: `/app/` is the site root (read only), `/str/` is a flat file area that JavaScript writes for Java
  (no directories), and `/files/` is persistent IndexedDB storage.
