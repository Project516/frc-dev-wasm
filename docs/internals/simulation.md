# Simulation and WPILib tools

## Sim GUI

The Sim GUI is WPILib's own `halsim_gui`, built to WebAssembly with the real HAL simulation linked in (the HAL
mirror). Timing is replaced by `MockHooks.cpp`. It finds the `SimHost` the IDE offers at
`window.parent.frcDevWasmSim`.

- `simgui/Mirror.cpp` applies the robot's halsim_ws messages to the HAL data, and sends the GUI's input changes back
  through the `halsim_ws_core` providers. Values from the robot are applied with a flag set, so they are not echoed
  back. The Java shim stays the authority.
- Only what halsim_ws carries is mirrored: no CAN or gyro data, and SimDevice numbers are doubles.
- The robot JVM shares the page's thread, and presenting the canvas is the expensive part of a frame. So the GUI
  caps its frame rate, and lowers it after a second without input (a connected gamepad counts as input). While the
  IDE hides the tab (`data-hidden` on the frame, set in `apps/ide/src/frc/toolView.ts`), frames and the driver
  station keep running, but the canvas is drawn a few times a second.
- Like `halsim_gui`, it keeps `simgui.json`, `simgui-ds.json` and `simgui-window.json` in the robot project folder.
- In 2027, op modes go through three DriverStation keys of ours (`>opmode`, `<opmode_options`, `<program_state`,
  see [bridge-protocol.md](bridge-protocol.md)), since upstream's keys have no colors or program state. A robot that publishes no
  options (timed and command-based) enables as before.

## WPILib tools in WebAssembly

`packages/wpigui-tools` builds Glass, OutlineViewer, DataLogTool, SysId and the Sim GUI from allwpilib once per
season. Shared libraries (wpiutil, ntcore with a browser WebSocket transport, imgui, wpigui, libglass) are built
once, plus a small entry per app in `targets/<year>.mjs`.

- The build has no threads. Where a tool would start a thread, a patch runs the work on the main thread, in slices
  for log reading.
- Upstream changes are small patches in `patches/<year>/`, applied to a copy of the sources. Our own sources are in
  `src/` (2026) and `src/2027/`, with `src/shell/` shared.
- 2026 draws with GLFW and WebGL2. 2027 uses SDL3 with its 2D renderer, since a browser has no SDL GPU; wpigui's own
  code is patched for that.
- File dialogs: `portable-file-dialogs` is replaced by a version that sends a `pick` message to `window.parent`
  (protocol in `src/shell/files.js`, IDE side in `apps/ide/src/frc/toolFiles.ts`). The workspace appears in MEMFS
  under `/ws`, and files a tool writes there go back to the workspace when closed. A new tool gets this without
  extra code.

## NetworkTables

The IDE runs an NT4 server in the page for dashboards and tools.

- Like a robot's own server, it serves only while a robot program runs. It refuses connections before, and drops
  them when the program stops, so dashboards show disconnected and reconnect on the next run.
- It sends a client's values at the smallest `periodic` of its subscriptions, and keeps every value for an `all`
  subscription. The Sim GUI's client (`simgui`) gets every flush, since desktop `halsim_gui` reads the robot's own
  instance.
- SmartDashboard bundles the NetworkTables 3 API of 2020, so `packages/java/smartdashboard` replaces its natives
  with a client that talks to this server over the bridge.
