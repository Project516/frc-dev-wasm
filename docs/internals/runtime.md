# Runtime

How robot code is compiled and run in the page, and what a maintainer gets wrong about it.

## Two JVMs

Each season picks its JVM (`JAVA_WEB_YEARS` in `packages/runtime/src/years.ts`): CheerpJ 5.0 for 2026 and java-web
for 2027. Both define the same globals, so `Jvm` drives either one. Swing tools (RobotBuilder, SmartDashboard) run on
CheerpJ 4.3, because they do not open on 5.0. Both runtimes include `jdk.compiler`, so the site serves no javac.

CheerpJ traps that shim code must respect:

- It runs no finalizers or Cleaners. It clears weak references only sometimes and never enqueues them. Shim code
  cannot rely on any of them to free memory.
- `Arrays.equals` and `Arrays.mismatch` on `double[]` give wrong results when the first elements match (4.3 and
  5.0). Shim code compares double arrays itself.
- A directory on the classpath needs a trailing slash, and a directory under `/app/` does not work at all. Use
  jars.
- It needs HTTP Range support from the server. Vite's dev and preview servers have it. `python -m http.server`
  does not.

java-web traps:

- npm does not serve its releases after 0.1.3, so `packages/java-web/build.mjs` builds it from the commit in
  `COMMIT`.
- Its own tests have no FRC code. After each bump, run `pnpm --filter @frc-dev-wasm/java-web test` and
  `pnpm --filter @frc-dev-wasm/ide test:2027`. Report a failure java-web causes upstream with a minimal Java
  reproducer.
- The JDK modules are served as `.jar` files and read with HTTP Range. Hosts such as GitHub Pages compress other
  types and then apply Range to the compressed bytes.
- `jdk.localedata` is left out to save 26 MB, so other locales format as English.

## Compiling

The compile JVM keeps javac's file manager between builds, so classpath jars stay indexed. javac never rereads a
jar it has opened, so a jar whose bytes change needs a new path. The robot classes of a test compile get a counter
in their path for this reason.

As Gradle's up-to-date check does, a build reuses the classes of the last one when nothing it compiles from has
changed (`apps/ide/src/frc/buildCache.ts`). They are kept in the project's `build/frc-dev-wasm/`, so
`./gradlew clean` removes them. The time that gversion writes does not count as a change. A build of the same
sources waits for one that is compiling them and reuses its classes, as a second Gradle build waits for the first
one's lock.

gversion's class is written into the project folder as Gradle does. A file already in the project is replaced only
when `build.gradle` runs `createVersionFile` before `compileJava`.

## Gradle is read, not run

`packages/runtime/src/gradle.ts` reads `build.gradle`: dependencies, repositories, the `test` block, and variables
from `def`, `ext`, `gradle.properties` and JSON files the script parses. Anything it cannot read becomes a warning
that names the line. Never drop an unreadable line silently.

`libraries.ts` resolves versions as Gradle does: the highest version of a library wins, except that a vendordep
keeps the versions it lists, and WPILib or a vendordep wins over `build.gradle` for a library they provide.

## Vendor and Maven libraries

The site serves no vendor jar. For each `javaDependency` of a project's vendordeps, the browser downloads the jar
from the vendordep's `mavenUrls`, through the proxy when the server sends no CORS headers. The compile JVM transforms
it with `NativeStubber`, and the result goes to Cache Storage (memory where that is unavailable).

- The cache key holds the repository host, group, artifact, version and transform version. One vendordep cannot
  replace what another project gets for the same coordinate.
- Group, artifact and version are checked against `[A-Za-z0-9._+-]` first, since they become cache keys and paths.
- The transform version is a hash of `NativeStubber.java`, the Impl list and the ASM jar's name. Any edit to
  `NativeStubber.java`, comments included, makes every user download and transform their vendor jars again.
- Plain Maven libraries skip the transform unless `classfile.ts` finds native methods or loaders in them.
- Maven Central and frcmaven send no CORS headers, so their downloads use the proxy. A custom repository the proxy
  does not list works only when it sends CORS headers itself.

What `NativeStubber` does beyond natives:

- A library that calls C through `java.lang.foreign` gets its static downcall wrappers replaced like natives. The
  methods that create downcall handles return null, since java-web has no library to look symbols up in.
- Calls that load native libraries are removed.
- `HttpClient.newHttpClient()` and `newBuilder()` return a client that fails requests, because the JVMs have no
  sockets.

## OpenCV

WPILib's OpenCV jar is on every robot classpath. `packages/java/opencv` implements the natives that PhotonVision's
camera simulation needs, in Java. Every other native returns its default, so drawing and filtering do nothing.
Mats are plain arrays, and `submat`, `row` and `col` are copies, not views.

## JUnit

`./gradlew test` and Test Robot Code run JUnit in a JVM of its own. The shim stands in for the native HAL that
GradleRIO's `configureTestTasks` puts on the test JVM's library path. The launcher (`packages/java/junit`) prints
what Gradle's console prints with the logging GradleRIO sets. `packages/java/junit/test/expected.txt` is what Gradle
printed for its fixtures, and the Java tests compare against it.

## Robot programs

- `System.in` is empty, as in Gradle's `JavaExec` tasks.
- DataLogs a robot program writes are copied into the project's `logs/` folder when it exits. Only logs under the
  robot's working directory are copied.
