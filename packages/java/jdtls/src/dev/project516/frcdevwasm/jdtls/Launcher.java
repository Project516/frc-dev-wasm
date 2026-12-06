package dev.project516.frcdevwasm.jdtls;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import java.util.Base64;

/**
 * Starts the Eclipse JDT language server in java-web. The page gets the server's standard output through
 * {@link #out} and keeps the project's source files in the VM's file system through {@link #files}.
 *
 * <p>The first argument pair is `-configuration <dir>`: the stock config.ini of the server (under the
 * system property frcdevwasm.server) is copied there, since Equinox writes to its configuration area.
 */
public final class Launcher {
  static native void out(byte[] bytes);

  /** Waits for the next batch of changes: lines of `W<TAB>path<TAB>content` or `D<TAB>path`, absolute paths and contents in base64. */
  static native String files();

  static native void report(byte[] text);

  static void report(String text) {
    report(text.getBytes(StandardCharsets.UTF_8));
  }

  public static void main(String[] args) throws Exception {
    Path configuration = Path.of(argument(args, "-configuration"));
    Files.createDirectories(configuration);
    Files.copy(Path.of(System.getProperty("frcdevwasm.server"), "config_linux", "config.ini"), configuration.resolve("config.ini"), StandardCopyOption.REPLACE_EXISTING);

    apply(files());
    Thread sync = new Thread(Launcher::syncForever, "workspace-sync");
    sync.setDaemon(true);
    sync.start();
    Thread dumper = new Thread(() -> {
      for (;;) {
        try {
          Thread.sleep(5_000);
          report("beat");
          Thread probe = new Thread(() -> {
            System.err.print("=== stderr probe\n");
            System.err.flush();
            report("stderr ok");
          }, "frcdevwasm-stderr-probe");
          probe.setDaemon(true);
          probe.start();
        } catch (Throwable e) {
          e.printStackTrace();
        }
      }
    }, "frcdevwasm-dumper");
    dumper.setDaemon(true);
    dumper.start();

    OutputStream page = new OutputStream() {
      @Override
      public void write(int b) {
        out(new byte[] {(byte) b});
      }

      @Override
      public void write(byte[] b, int off, int len) {
        out(Arrays.copyOfRange(b, off, off + len));
      }
    };
    // The language server writes whole messages and flushes after each
    System.setOut(new PrintStream(new BufferedOutputStream(page, 1 << 16), false));
    Class.forName("org.eclipse.equinox.launcher.Main").getMethod("main", String[].class).invoke(null, (Object) args);
  }

  static void dump(String why) {
    StringBuilder dump = new StringBuilder("=== thread dump " + why + " " + System.currentTimeMillis() + "\n");
    for (var entry : Thread.getAllStackTraces().entrySet()) {
      dump.append('"').append(entry.getKey().getName()).append("\" ").append(entry.getKey().getState()).append('\n');
      for (StackTraceElement frame : entry.getValue()) dump.append("    at ").append(frame).append('\n');
    }
    report(dump.toString());
  }

  private static String argument(String[] args, String name) {
    for (int i = 0; i < args.length - 1; i++) if (args[i].equals(name)) return args[i + 1];
    throw new IllegalArgumentException("missing " + name);
  }

  // The page holds messages to the server until this asks for the next batch, so no failure may end the loop
  private static void syncForever() {
    for (;;) {
      try {
        apply(files());
      } catch (Throwable e) {
        e.printStackTrace();
      }
    }
  }

  private static void apply(String batch) throws IOException {
    for (String line : batch.split("\n")) {
      if (line.isEmpty()) continue;
      String[] fields = line.split("\t");
      Path path = Path.of(new String(Base64.getDecoder().decode(fields[1]), StandardCharsets.UTF_8)).normalize();
      if (path.toString().equals("/tmp/frcdevwasm-dump")) {
        new Thread(() -> dump("requested"), "frcdevwasm-dump").start();
        continue;
      }
      if (fields[0].equals("W")) {
        Files.createDirectories(path.getParent());
        Files.write(path, Base64.getDecoder().decode(fields.length > 2 ? fields[2] : ""));
      } else {
        delete(path.toFile());
      }
    }
  }

  private static void delete(File file) {
    File[] children = file.listFiles();
    if (children != null) for (File child : children) delete(child);
    file.delete();
  }
}
