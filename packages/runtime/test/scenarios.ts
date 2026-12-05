import { DeviceState, JavaCompiler, Nt4Server, RobotSession, SIM_HOST_GLOBAL, TestRun, VendorLibraries, loadRobotProject, loadRuntimeAssets, loadTestSources, resolveProjectJars, resolveTestJars, testClassNames, type BridgeMessage, type SimHost, type SimStatus } from '../src/index.ts';
import type { RuntimeAssets } from '../src/assets.ts';

// A TimedRobot with a PWM motor and a joystick, for the Sim GUI tests. It prints
// what the program sees, one SIMGUI line per change.
const SIMGUI_ROBOT_2027 = `package frc.robot;

import org.wpilib.driverstation.Joystick;
import org.wpilib.framework.TimedRobot;
import org.wpilib.hardware.discrete.PWM;

public class Robot extends TimedRobot {
  private final PWM motor = new PWM(0);
  private final Joystick stick = new Joystick(0);
  private String last = "";

  private void report(String line) {
    if (!line.equals(last)) {
      last = line;
      System.out.println("SIMGUI " + line);
    }
  }

  public Robot() {
    System.out.println("SIMGUI started");
  }

  @Override
  public void disabledPeriodic() {
    motor.setPulseTimeMicroseconds(1500);
    report("disabled");
  }

  @Override
  public void teleopPeriodic() {
    motor.setPulseTimeMicroseconds(1750);
    report("teleop enabled=" + isTeleopEnabled() + " axis0=" + stick.getRawAxis(0));
  }
}
`;

const MAIN_2027 = `package frc.robot;

import org.wpilib.framework.RobotBase;

public final class Main {
  private Main() {}

  public static void main(String... args) {
    RobotBase.startRobot(Robot::new);
  }
}
`;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Publishes what a simulated robot would: a Field2d, a moving value and a few plain topics.
function simulatedRobot() {
  const server = new Nt4Server();
  (window as unknown as { frcDevWasmNt4: Nt4Server }).frcDevWasmNt4 = server;
  server.publish('/SmartDashboard/Field/.type', 'string', 'Field2d');
  server.publish('/SmartDashboard/Mode', 'string', 'teleop');
  server.publish('/SmartDashboard/Enabled', 'boolean', true);
  let tick = 0;
  setInterval(() => {
    tick += 1;
    const t = tick / 20;
    const x = 8 + 3 * Math.cos(t / 2);
    const y = 4 + 2 * Math.sin(t / 2);
    const degrees = (t * 30) % 360;
    const pose = new DataView(new ArrayBuffer(24));
    [x, y, (degrees * Math.PI) / 180].forEach((value, i) => pose.setFloat64(i * 8, value, true));
    server.publish('/SmartDashboard/Field/robotPose', 'struct:Pose2d', new Uint8Array(pose.buffer));
    server.publish('/SmartDashboard/Sine', 'double', Math.sin(t));
  }, 50);
  const toRobot: BridgeMessage[] = [];
  server.attachRobot((message) => toRobot.push(message));
  (window as unknown as { toRobot: BridgeMessage[] }).toRobot = toRobot;
  return server;
}

// The workspace side of tool file access (apps/ide/src/frc/toolFiles.ts), over a
// map of workspace paths to bytes. The test queues `answers`, the paths each
// dialog returns, before the tool opens a dialog.
function workspaceFiles(initial: Record<string, number[] | string>) {
  const w = window as unknown as { workspace?: { files: Map<string, Uint8Array>; answers: string[][]; picks: unknown[] } };
  if (!w.workspace) {
    const files = new Map<string, Uint8Array>();
    const state = { files, answers: [] as string[][], picks: [] as unknown[] };
    w.workspace = state;
    window.addEventListener('message', (event) => {
      const message = event.data;
      if (!message?.frcToolFiles) return;
      if (message.type === 'pick') {
        state.picks.push(message);
        const paths = state.answers.shift() ?? [];
        const picked = paths.map((path) => ({ path, data: message.kind === 'open' ? files.get(path) : undefined }));
        (event.source as Window).postMessage({ frcToolFiles: true, type: 'picked', id: message.id, files: picked }, event.origin);
      } else if (message.type === 'read') {
        const found = (message.paths as string[]).flatMap((path) => (files.has(path) ? [{ path, data: files.get(path) }] : []));
        (event.source as Window).postMessage({ frcToolFiles: true, type: 'picked', id: message.id, files: found }, event.origin);
      } else if (message.type === 'write') {
        files.set(message.path, message.data);
      }
    });
  }
  for (const [path, data] of Object.entries(initial)) {
    w.workspace.files.set(path, typeof data === 'string' ? new TextEncoder().encode(data) : Uint8Array.from(data));
  }
  return w.workspace;
}

// Each scenario returns a JSON-serializable summary; test/run.mjs checks it.
const scenarios = {
  async robotStartupFailure() {
    const before = new Set(document.querySelectorAll('iframe'));
    const loader = URL.createObjectURL(new Blob([
      'globalThis.cheerpjInit = async () => {}; globalThis.cheerpOSAddStringFile = () => {};',
    ], { type: 'application/javascript' }));
    try {
      const assets: RuntimeAssets = {
        year: '2027', wpilibVersion: 'test', wpilibClasspath: [], provided: new Set(), wpilibSources: new Map(),
        tools: '', shim: '', junit: '', jvmLoader: loader,
        url: (file) => new URL(file, location.href),
      };
      const error = await RobotSession.start({
        assets,
        jar: new Uint8Array(),
        vendorJars: [{ key: 'test:vendor:1', name: 'vendor-1.jar', data: async () => { throw new Error('vendor cache read failed'); } }],
      }).then(() => '', (e: Error) => e.message);
      if (error !== 'vendor cache read failed') throw new Error(`Unexpected startup result: ${error}`);
      const remaining = [...document.querySelectorAll('iframe')].filter((frame) => !before.has(frame)).length;
      if (remaining !== 0) throw new Error(`Failed startup leaked ${remaining} JVM iframe(s)`);
      return { error, remaining };
    } finally {
      URL.revokeObjectURL(loader);
      for (const frame of document.querySelectorAll('iframe')) if (!before.has(frame)) frame.remove();
    }
  },

  // The IDE's server serves only while a robot program runs, as a robot's own server does.
  async nt4RobotOnly() {
    const server = new Nt4Server({ robotOnly: true });
    const peer = () => {
      const state = { closed: '' };
      return { state, peer: { text: () => undefined, binary: () => undefined, close: (code: number, reason: string) => (state.closed = `${code} ${reason}`) } };
    };
    const protocols = ['v4.1.networktables.first.wpi.edu'];
    const refused = server.connect('/nt/before', protocols, peer().peer) === null;
    server.attachRobot(() => undefined);
    const dashboard = peer();
    const accepted = server.connect('/nt/dash', protocols, dashboard.peer) !== null;

    server.detachRobot();
    const result = { refused, accepted, dashboardClosed: dashboard.state.closed };
    if (!refused || !accepted || !dashboard.state.closed.startsWith('1001')) throw new Error(JSON.stringify(result));
    return result;
  },

  async nt4Server() {
    const server = new Nt4Server();
    const toRobot: BridgeMessage[] = [];
    server.attachRobot((m) => toRobot.push(m));
    (window as unknown as { frcDevWasmNt4: Nt4Server }).frcDevWasmNt4 = server;
    const robot = (type: string, data: Record<string, unknown>) => server.handleRobotMessage({ type, device: '', data });
    robot('nt.announce', { id: 1, name: '/SmartDashboard/speed', type: 'double', properties: {} });
    robot('nt.value', { id: 1, ts: 1000, value: 0.5 });
    robot('nt.announce', { id: 2, name: '/SmartDashboard/mode', type: 'string', properties: {} });
    robot('nt.value', { id: 2, ts: 1000, value: 'teleop' });

    const frame = document.createElement('iframe');
    frame.src = './dashboard.html';
    document.body.append(frame);
    await wait(2000);
    robot('nt.announce', { id: 3, name: '/Robot/pose', type: 'double[]', properties: {} });
    robot('nt.value', { id: 3, ts: 2000, value: [1, 2, 3] });
    robot('nt.value', { id: 1, ts: 2000, value: 3 });
    await wait(3000);
    const client = frame.contentWindow as unknown as { ntSeen: Record<string, unknown>; ntConnected: boolean };
    const result = { connected: client.ntConnected, seen: { ...client.ntSeen }, toRobot, topics: server.getTopics().map((t) => t.name) };
    frame.remove();
    return result;
  },

  async elastic(year: string) {
    const server = new Nt4Server();
    const connections: string[] = [];
    const connect = server.connect.bind(server);
    server.connect = (path, protocols, peer) => {
      connections.push(`${path} ${protocols.join(',')}`);
      return connect(path, protocols, peer);
    };
    (window as unknown as { frcDevWasmNt4: Nt4Server }).frcDevWasmNt4 = server;
    server.handleRobotMessage({ type: 'nt.announce', device: '', data: { id: 1, name: '/SmartDashboard/Speed', type: 'double', properties: {} } });
    server.handleRobotMessage({ type: 'nt.value', device: '', data: { id: 1, ts: 1, value: 1.25 } });
    const frame = document.createElement('iframe');
    frame.style.cssText = 'width:1200px;height:800px';
    frame.src = `/runtime/${year}/tools/elastic/index.html`;
    document.body.append(frame);
    await wait(25000);
    return { connections, topics: server.getTopics().map((t) => t.name) };
  },

  async advantagescope() {
    const server = new Nt4Server();
    (window as unknown as { frcDevWasmNt4: Nt4Server }).frcDevWasmNt4 = server;
    const pose = new DataView(new ArrayBuffer(24));
    [1.5, 2.5, 0.5].forEach((v, i) => pose.setFloat64(i * 8, v, true));
    const encoder = new TextEncoder();
    server.publish('/.schema/struct:Rotation2d', 'structschema', encoder.encode('double value'));
    server.publish('/.schema/struct:Pose2d', 'structschema', encoder.encode('double x;double y;Rotation2d rotation'));
    server.publish('/SmartDashboard/Speed', 'double', 1.25);
    server.publish('/SmartDashboard/Mode', 'string', 'teleop');
    server.publish('/Robot/Pose', 'struct:Pose2d', new Uint8Array(pose.buffer));
    const frame = document.createElement('iframe');
    frame.id = 'advantagescope';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
    frame.src = '/runtime/tools/advantagescope/index.html';
    document.body.append(frame);
    return { topics: server.getTopics().map((t) => `${t.name} ${t.type}`) };
  },

  // Glass in an iframe against a simulated robot, see simulatedRobot. Driven by
  // packages/wpigui-tools/test/glass.mjs.
  async glassStart(year = '2027') {
    simulatedRobot();
    const frame = document.createElement('iframe');
    frame.id = 'glass';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
    frame.src = `/runtime/${year}/tools/glass/index.html`;
    document.body.append(frame);
    return 'started';
  },

  // Any wpigui tool in an iframe next to simulatedRobot, with an in-memory
  // workspace holding `files` (bytes as number arrays). See workspaceFiles.
  async toolStart(app: string, files: Record<string, number[] | string> = {}, year = '2027') {
    simulatedRobot();
    workspaceFiles(files);
    const frame = document.createElement('iframe');
    frame.id = 'tool';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
    frame.src = `/runtime/${year}/tools/${app}/index.html`;
    document.body.append(frame);
    return 'started';
  },

  // SIMGUI_ROBOT_2027 simulated for the Sim GUI, which opens in an iframe the way the IDE
  // opens it: the window offers a SimHost and the NT4 server, then the robot starts.
  // Driven by packages/wpigui-tools/test/simgui.mjs, which reads window.simTest.
  async simGuiStart(app = 'simgui', year = '2027') {
    const assets = await loadRuntimeAssets(year, '/runtime/');
    const compiler = new JavaCompiler(assets);
    const built = await compiler.compile({ 'frc/robot/Main.java': MAIN_2027, 'frc/robot/Robot.java': SIMGUI_ROBOT_2027 });
    compiler.dispose();
    if (!built.jar) throw new Error(`build failed: ${JSON.stringify(built.diagnostics.slice(0, 5))}`);

    const nt = new Nt4Server();
    const devices = new DeviceState();
    const listeners = new Set<(messages: BridgeMessage[]) => void>();
    const statusListeners = new Set<(status: SimStatus) => void>();
    let status: SimStatus = 'starting';
    let robot: RobotSession | undefined;
    const test = { status: status as SimStatus, console: '', toRobot: [] as BridgeMessage[], robot: undefined as RobotSession | undefined };
    const setStatus = (next: SimStatus) => {
      status = test.status = next;
      for (const listener of statusListeners) listener(next);
    };
    const host: SimHost = {
      listen: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
      send(message) {
        test.toRobot.push(message);
        robot?.send(message);
        if (robot && message.type !== 'sim.timing') devices.apply(message);
      },
      snapshot: () => devices.snapshot(),
      status: () => status,
      year: () => year,
      projectRoot: () => '/workspace/MyRobot',
      onStatus: (listener) => (statusListeners.add(listener), () => statusListeners.delete(listener)),
      nt,
    };
    workspaceFiles({});
    Object.assign(window, { [SIM_HOST_GLOBAL]: host, frcDevWasmNt4: nt, simTest: test });

    const frame = document.createElement('iframe');
    frame.id = 'tool';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
    frame.src = `/runtime/${year}/tools/${app}/index.html`;
    document.body.append(frame);

    nt.attachRobot((message) => robot?.send(message));
    robot = await RobotSession.start({
      assets,
      jar: built.jar,
      onMessages: (messages) => {
        if (status === 'starting') setStatus('running');
        for (const message of messages) {
          if (message.type === 'console') test.console += String(message.data.text ?? '');
          else if (message.type.startsWith('nt.')) nt.handleRobotMessage(message);
          else devices.apply(message);
        }
        for (const listener of listeners) listener(messages);
      },
    });
    test.robot = robot;
    return 'started';
  },

  // A robot program that logs with DataLogManager, then stops. The log lands in the
  // in-memory workspace under /workspace/MyRobot, as the IDE puts it in the project.
  async robotDataLog() {
    const assets = await loadRuntimeAssets('2027', '/runtime/');
    const compiler = new JavaCompiler(assets);
    const built = await compiler.compile({
      'frc/robot/Main.java': MAIN_2027,
      'frc/robot/Robot.java': `package frc.robot;
import org.wpilib.datalog.DoubleLogEntry;
import org.wpilib.framework.TimedRobot;
import org.wpilib.system.DataLogManager;
public class Robot extends TimedRobot {
  private final DoubleLogEntry value;
  private int count;
  public Robot() {
    DataLogManager.start();
    DataLogManager.log("sim log started");
    value = new DoubleLogEntry(DataLogManager.getLog(), "/Test/Counter");
  }
  @Override public void robotPeriodic() { value.append(++count); }
}`,
    });
    compiler.dispose();
    if (!built.jar) return { built: false, diagnostics: built.diagnostics };
    const saved: { path: string; size: number }[] = [];
    let output = '';
    const robot = await RobotSession.start({
      assets,
      jar: built.jar,
      onMessages: (messages) => {
        for (const m of messages) if (m.type === 'console') output += String(m.data.text ?? '');
      },
      onLogFiles: (files) => {
        for (const file of files) {
          workspaceFiles({}).files.set(`/workspace/MyRobot/${file.path}`, file.data);
          saved.push({ path: `/workspace/MyRobot/${file.path}`, size: file.data.length });
        }
      },
    });
    for (let i = 0; i < 240 && !output.includes('sim log started'); i++) await wait(500);
    await wait(2000);
    await robot.stop();
    return { built: true, started: output.includes('sim log started'), saved };
  },

  // `./gradlew test` on a project with JUnit 5 tests: resolves, compiles and runs them in a JVM of their own
  async junit(year: string, variant = '') {
    return junit(year, variant);
  },
};

// A project with the stock template's test lines, and tests that pass, fail, are skipped, print, call the HAL and nest.
const JUNIT_BUILD_GRADLE = (mockito: string, jupiter: string) => `plugins {
    id "java"
    id "org.wpilib.GradleRIO" version "2027.0.0-alpha-7"
}
def ROBOT_MAIN_CLASS = "frc.robot.Main"
dependencies {
    implementation wpi.java.deps.wpilib()
    testImplementation 'org.junit.jupiter:junit-jupiter:${jupiter}'
    testRuntimeOnly 'org.junit.platform:junit-platform-launcher'${mockito ? `\n    testImplementation 'org.mockito:mockito-core:${mockito}'` : ''}
}
test {
    useJUnitPlatform()
    systemProperty 'junit.jupiter.extensions.autodetection.enabled', 'true'
}
`;

const JUNIT_MAIN = `package frc.robot;

public class Calculator {
  public static int add(int a, int b) {
    return a + b;
  }

  public int twice(int a) {
    return 2 * a;
  }
}
`;

const MOCKITO_TEST = `package frc.robot;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.util.List;
import org.junit.jupiter.api.Test;

class MockTest {
  @Test
  void mocksAnInterface() {
    List<String> list = mock(List.class);
    when(list.size()).thenReturn(3);
    assertEquals(3, list.size());
  }

  @Test
  void mocksAClass() {
    Calculator calculator = mock(Calculator.class);
    when(calculator.twice(2)).thenReturn(5);
    assertEquals(5, calculator.twice(2));
    verify(calculator).twice(2);
  }
}
`;

const JUNIT_TESTS = () => `package frc.robot;

import static org.junit.jupiter.api.Assertions.*;

import org.wpilib.hardware.hal.HAL;
import org.junit.jupiter.api.*;

class CalculatorTest {
  @Test
  void adds() {
    assertEquals(4, Calculator.add(2, 2));
  }

  @Test
  void failsOnPurpose() {
    assertEquals(5, Calculator.add(2, 2), "two and two");
  }

  @Test
  @Disabled("not today")
  void skipped() {}

  @Test
  void prints() {
    System.out.println("hello from a test");
  }

  @Test
  void halInitializes() {
    HAL.initialize();
    HAL.shutdown();
  }

  @Nested
  class Inner {
    @Test
    void nestedPasses() {}
  }
}
`;

async function junit(year: string, variant: string) {
  const assets = await loadRuntimeAssets(year, '/runtime/');
  const encoder = new TextEncoder();
  const files = new Map<string, Uint8Array>();
  const put = (path: string, text: string) => files.set(path, encoder.encode(text));
  const mockito = variant.startsWith('mockito-') ? variant.slice('mockito-'.length) : '';
  const jupiter = variant.startsWith('jupiter-') ? variant.slice('jupiter-'.length) : '5.10.1';
  put('build.gradle', JUNIT_BUILD_GRADLE(mockito, jupiter));
  if (mockito) put('src/test/java/frc/robot/MockTest.java', MOCKITO_TEST);
  put('src/main/java/frc/robot/Calculator.java', JUNIT_MAIN);
  put('src/test/java/frc/robot/CalculatorTest.java', JUNIT_TESTS());
  put('src/test/resources/junit-platform.properties', 'junit.jupiter.execution.parallel.enabled=false\n');
  const projectFiles = { read: async (path: string) => files.get(path), list: async (dir: string) => [...files.keys()].filter((path) => path.startsWith(dir)) };
  const project = await loadRobotProject(projectFiles, assets, 'junit');
  const compiler = new JavaCompiler(assets);
  const libraries = new VendorLibraries({ assets, transform: (jar, name) => compiler.transformVendorJar(jar, name), proxy: () => 'https://frc-proxy.project516.dev' });
  const timings: Record<string, number> = {};
  const lap = (name: string, since: number) => (timings[name] = Math.round(performance.now() - since));
  try {
    let t = performance.now();
    const jars = await resolveProjectJars(project, (requirements) => libraries.resolve(requirements));
    const main = await compiler.compile(project.sources, { classpath: project.classpath, vendorJars: jars.compile });
    if (!main.jar) throw new Error(`main build failed: ${JSON.stringify(main.diagnostics.slice(0, 5))}`);
    lap('main', t);
    t = performance.now();
    const warnings: string[] = [...project.warnings];
    const resolver = { resolve: (requirements: Parameters<typeof libraries.resolve>[0]) => libraries.resolve(requirements), managedVersions: (bom: Parameters<typeof libraries.managedVersions>[0]) => libraries.managedVersions(bom) };
    const testJars = await resolveTestJars(project, project.test.framework, resolver, warnings);
    lap('testJars', t);
    t = performance.now();
    const sources = await loadTestSources(projectFiles);
    const tests = await compiler.compile(sources, { classes: main.jar, classpath: project.classpath, vendorJars: testJars.compile });
    if (!tests.jar) throw new Error(`test build failed: ${JSON.stringify(tests.diagnostics.slice(0, 5))}`);
    lap('compileTests', t);
    t = performance.now();
    const output: string[] = [];
    const run = await TestRun.start({
      assets,
      mainJar: main.jar,
      testJar: tests.jar,
      jars: testJars.runtime,
      classpath: project.classpath,
      classes: testClassNames(tests.jar),
      systemProperties: project.test.systemProperties,
      onOutput: (text) => {
        output.push(text);
        console.log(`junit output: ${text.trimEnd()}`);
      },
    });
    const timeout = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 600_000));
    const code = await Promise.race([run.exit, timeout]);
    if (code === 'timeout') run.kill();
    lap('run', t);
    return { code, timings, warnings, jars: testJars.runtime.map((j) => j.name), output };
  } finally {
    compiler.dispose();
  }
}

(window as unknown as { scenarios: typeof scenarios }).scenarios = scenarios;
