import type { JavaWebConnection } from './cheerpj.ts';
import { Jvm } from './jvm.ts';

/** A change to the project's files in the language server's VM: the file's new bytes, or no bytes when it is deleted. */
export interface WorkspaceChange {
  /** Absolute path in the VM, the same as in the workbench, such as `/workspace/MyRobot/src/main/java/frc/robot/Robot.java`. Deleting a folder deletes what is in it. */
  path: string;
  data?: Uint8Array;
}

export interface JdtlsOptions {
  /** The script that defines java-web's API. */
  loader: string;
  /** java-web path of `frcdevwasm-jdtls.jar`, which has the launcher. */
  jar: string;
  /** java-web path of the language server's folder, the one with `plugins/` and `config_linux/`. */
  server: string;
  /** java-web path of the Equinox launcher jar in it. */
  launcher: string;
  /** System properties, as `name=value`. */
  properties: string[];
  /** The arguments of the Equinox launcher: `-configuration <dir> -data <dir>`. */
  args: string[];
  /** Heap limit in the form of `-Xmx`, such as `1g`. */
  maxHeap?: string;
  /** Java agents, as `jar` or `jar=options` paths in the VM, such as Lombok's. */
  javaAgents?: string[];
  /** The `/app/` folder of the site's base, which has the `java-web.list` files Equinox finds bundles with. */
  listingRoot: string;
  /** The project's files, which are in the VM before the language server starts. */
  files: WorkspaceChange[];
  /** Files for `/str/`, such as vendor jars, which are in the VM before the language server starts. */
  libraries: { path: string; data: Uint8Array }[];
  onStdout: (bytes: Uint8Array) => void;
  onOutput: (text: string) => void;
  onExit: (code: number) => void;
}

const LAUNCHER = 'dev.project516.frcdevwasm.jdtls.Launcher';
const NATIVE = 'Java_dev_project516_frcdevwasm_jdtls_Launcher_';

const utf8 = new TextEncoder();
// Paths are base64 too, so a tab or newline in a folder name cannot split a record
const encode = (changes: WorkspaceChange[]): string =>
  changes.map(({ path, data }) => (data ? `W\t${base64(utf8.encode(path))}\t${base64(data)}\n` : `D\t${base64(utf8.encode(path))}\n`)).join('');

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** The Eclipse JDT language server in a java-web VM of its own, talking LSP over the VM's standard streams. */
export class JdtlsServer {
  private readonly decoder = new TextDecoder();
  private pending: string[] = [];
  private waiting?: (batch: string) => void;
  // Callers of changeFiles, for the batches not yet taken and the batch the launcher is applying
  private unapplied: (() => void)[] = [];
  private applying: (() => void)[] = [];

  private constructor(private jvm?: Jvm) {}

  static async start(options: JdtlsOptions): Promise<JdtlsServer> {
    const server = new JdtlsServer();
    // The launcher waits for this first batch, even when it is empty
    server.pending.push(encode(options.files));
    server.jvm = await Jvm.create({
      loader: options.loader,
      javaProperties: [...options.properties, `frcdevwasm.server=${options.server}`],
      maxHeap: options.maxHeap,
      javaAgents: options.javaAgents,
      // Debug sessions reach the robot's VM through the loopback, and the page reaches the debug adapter's port
      sharedLoopback: true,
      listingRoot: options.listingRoot,
      onOutput: options.onOutput,
      natives: {
        async [`${NATIVE}out`](_lib: unknown, bytes: Int8Array) {
          options.onStdout(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length));
        },
        async [`${NATIVE}report`](_lib: unknown, bytes: Int8Array) {
          const g = globalThis as unknown as { frcDevWasmReports?: string[] };
          (g.frcDevWasmReports ??= []).push(`${new Date().toISOString().slice(11, 19)} ${new TextDecoder().decode(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length))}`);
        },
        async [`${NATIVE}files`]() {
          return server.nextBatch();
        },
      },
    });
    try {
      for (const { path, data } of options.libraries) server.jvm.writeFile(path, data);
    } catch (error) {
      server.kill();
      throw error;
    }
    server.jvm.runMain(LAUNCHER, [options.jar, options.launcher], ...options.args).then(
      // The VM's frame goes with the program
      (code) => (server.kill(), options.onExit(code)),
      () => (server.kill(), options.onExit(1)),
    );
    return server;
  }

  /** Feeds the server's standard input. */
  write(bytes: Uint8Array): void {
    this.jvm?.window.javaWebWriteStdin(this.decoder.decode(bytes, { stream: true }));
  }

  /** Connects to a port that the language server's VM listens on, such as the one of a debug session. */
  connect(port: number): Promise<JavaWebConnection> {
    if (!this.jvm) return Promise.reject(new Error('The Java language server is not running'));
    return this.jvm.window.javaWebConnect(port);
  }

  /** Makes a file readable at a `/str/` path, such as a vendor jar. */
  addLibrary(path: string, data: Uint8Array): void {
    this.jvm?.writeFile(path, data);
  }

  /** Brings the VM's copy of the project's files up to date. Resolves once the VM has them, or has ended. */
  changeFiles(changes: WorkspaceChange[]): Promise<void> {
    if (changes.length === 0 || !this.jvm) return Promise.resolve();
    const batch = encode(changes);
    return new Promise((applied) => {
      if (this.waiting) {
        const resolve = this.waiting;
        this.waiting = undefined;
        this.applying.push(applied);
        resolve(batch);
      } else {
        this.unapplied.push(applied);
        this.pending.push(batch);
      }
    });
  }

  private nextBatch(): Promise<string> {
    // The launcher asks for the next batch once it has applied the last one
    for (const applied of this.applying) applied();
    this.applying = this.unapplied;
    this.unapplied = [];
    if (this.pending.length > 0) {
      const batch = this.pending.join('');
      this.pending = [];
      return Promise.resolve(batch);
    }
    return new Promise((resolve) => (this.waiting = resolve));
  }

  kill(): void {
    this.jvm?.dispose();
    this.jvm = undefined;
    for (const applied of [...this.applying, ...this.unapplied]) applied();
    this.applying = [];
    this.unapplied = [];
  }
}
