export interface CheerpJInitOptions {
  status?: 'splash' | 'none' | 'default';
  natives?: Record<string, (...args: never[]) => unknown>;
  javaProperties?: string[];
  /** Limits live Java memory, in the form of `-Xmx`. */
  maxHeap?: string;
  /** The `/app/` folder whose `java-web.list` files, and those below it, give directory listings. */
  listingRoot?: string;
  /** Java agents, as `jar` or `jar=options` paths. Each runs its `premain` before `main`, in order. */
  javaAgents?: string[];
  /** Lets VMs in other same-origin frames reach this one's listening ports on 127.0.0.1, and the other way round. */
  sharedLoopback?: boolean;
  /** The `-agentlib:jdwp` options, such as `transport=dt_socket,server=y,suspend=y,address=5005`. */
  jdwp?: string;
  preloadResources?: Record<string, number[]>;
}

/** A connection to a port a java-web VM listens on, as WebSocketStream gives. */
export interface JavaWebConnection {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close(): void;
}

// The globals java-web defines on the window that loaded it, with CheerpJ's API.
export type CheerpJWindow = Window & typeof globalThis & {
  cheerpjInit(options?: CheerpJInitOptions): Promise<void>;
  cheerpjRunMain(className: string, classPath: string, ...args: string[]): Promise<number>;
  cheerpjRunLibrary(classPath: string): Promise<CheerpJLibrary>;
  cheerpOSAddStringFile(path: string, data: string | Uint8Array): void;
  cjFileBlob(path: string): Promise<Blob>;
  /** Feeds `System.in`. */
  javaWebWriteStdin(text: string | null): void;
  /** Connects to a port a VM listens on at 127.0.0.1. Rejects when nothing listens there. */
  javaWebConnect(port: number): Promise<JavaWebConnection>;
};

// Library mode proxies: `await lib.pkg.Class` resolves to a class whose static
// methods return promises.
export type CheerpJLibrary = Record<string, any>;
