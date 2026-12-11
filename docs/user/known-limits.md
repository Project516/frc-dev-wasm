# Known limits

What the browser IDE does not do yet, or does differently from the desktop WPILib tools.

## Browsers

- Use a Chromium browser: Chrome, Edge or a Chromebook. That is where it is tested.
- Firefox: the workbench opens and the WPILib project creator works. Creating, building and simulating a project are not
  tested there yet, so they may not work.
- Safari: creating, building and simulating a project, the tools and the Sim GUI work. Ctrl+Shift+P does not open the
  Command Palette there, F1 does. It has not been tested on a Mac yet.
- **Open Folder** for a folder on your disk needs the File System Access API, which only Chromium browsers have.
  Elsewhere, keep projects in the browser and use **Export Project as Zip**.

## Your projects

- Projects you create, clone or import live in the browser's own storage for this site. **WPILib: Clear Site
  Data**, or clearing the site's data in the browser, deletes them. Push to GitHub or use **Export Project as Zip**
  to keep a copy.
- One robot project per window, as on the desktop.

## Network

- The 2026 Java runtime (CheerpJ) loads from its own CDN, so the page needs a connection when it starts.
- Vendor libraries (CTRE, REV and others) download from the vendors the first time a project needs them, then come
  from the browser's cache. Without a connection, import the jars with **WPILib: Import Vendor Jars from Disk**.

## Building

- Gradle does not run. The IDE reads Groovy `build.gradle` files and does what GradleRIO would for building and simulating:
  dependencies, repositories, annotation processors, the gversion plugin and `./gradlew build` and `simulateJava` (`run` in 2027).
  Kotlin build scripts (`build.gradle.kts`) are not supported. Other plugins and custom tasks (Spotless and the like) are
  skipped, and the build prints a warning for lines it cannot read.
- `./gradlew test` and Test Robot Code run JUnit 4, 5 and 6 tests. Mockito does not work yet. Mockito 5 needs an instrumentation
  agent that neither JVM has, and Mockito 4 fails on a CheerpJ gap in 2026. `build` and `check` do not run the tests,
  and no HTML report or `build/test-results` is written.
- Java projects only. No Kotlin, C++, deploy to a robot or RioLog. Java debugging works for WPILib 2027 simulation only. See Java debugger below.
- A WPILib 2027 project builds with the newest 2027 alpha the site serves, even when `build.gradle` names an older
  one. The build warns when the versions differ.

## Simulation

- The Sim GUI only shows what the robot sends over the simulation WebSocket protocol: no CAN or gyro data, and
  SimDevice numbers are doubles.
- Vendor motor controllers and sensors are simulated by this project, not by the vendors' firmware, and some
  behaviour is approximated. See [vendor-sim.md](vendor-sim.md).
- OpenCV runs without its native library. What PhotonVision's camera simulation needs (matrices, projection, pose
  estimation, contours) is computed, and drawing, filtering and camera frames do nothing.
- 2026: CheerpJ runs no finalizers or Cleaners, so an OpenCV Mat is never freed. A zero-filled Mat gets memory only
  when something writes to it, so PhotonVision's blank camera frames cost nothing, but every other Mat stays allocated.
- 2026: `Arrays.equals` and `Arrays.mismatch` on `double[]` give wrong results or throw when the first elements match
  (a CheerpJ bug), so robot code that relies on them can see two different arrays as equal.
- 2027: REVLib devices are not simulated.

## Java debugger

- WPILib 2027 only, and only for the simulation. **WPILib: Debug Robot Code** runs the robot program in simulation and
  attaches Debugger for Java to it. Line breakpoints, stepping, the call stack, variables, watch and the Debug Console
  work. Debug Robot Code needs Java language support, which uses over a gigabyte of memory, and asks before it turns
  it on. A window that started before Java language support was on reloads once first.
- Function breakpoints (add one in the Breakpoints view as `package.Class#method`), data breakpoints (Break on Value
  Change on a field in the Variables view), Restart Frame and the toolbar's Restart, which stops the robot program and
  starts it again, work.
- Hot code replace works as on the desktop. Save the edit and press Hot Code Replace in the debug toolbar. Only a
  method body can change, since the browser JVM adds no methods or fields. For those, use Restart. The button waits
  for a save in progress and for the language server to build the saved file, which takes a few seconds here. As on the desktop, the replaced
  class comes from the language server's compiler (ecj) and the running one from javac, so the debugger can warn that the JVM contains obsolete methods while the new code runs, and a class
  with lambdas cannot be replaced, since ecj and javac name lambda methods differently.

## Speed

- The first build in a window starts the Java compiler, which takes longest. Later builds are faster, and a build
  with no changes since the last one reuses its classes, as Gradle does.
- Lombok's `@ExtensionMethod` still makes builds slower than on the desktop: Lombok checks the enclosing method for
  each method call in a class that uses it, and the browser JVM is slow at that. The site serves a lombok jar with
  upstream's fix for the worst of it (projectlombok/lombok#4103, not released yet). A team project that uses
  `@ExtensionMethod` in 8 files builds in about 200 seconds with it, and took 840 to 950 seconds without.
- 2027 compiles on java-web are slower and use more memory than 2026 ones. A large team project takes close to a
  minute and more than 1 GB on a laptop.
