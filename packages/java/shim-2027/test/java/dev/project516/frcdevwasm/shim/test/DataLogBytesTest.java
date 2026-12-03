package dev.project516.frcdevwasm.shim.test;

import dev.project516.frcdevwasm.shim.datalog.DataLogJNIImpl;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** The WPILOG bytes of an in-memory log, against an encoder written from the file format. */
public final class DataLogBytesTest {
  /** Timestamps go in as nanoseconds and the file has microseconds. */
  private static final long NS = 1000;

  private static final class Reference {
    final ByteArrayOutputStream out = new ByteArrayOutputStream();

    Reference(String extra) {
      byte[] e = extra.getBytes(StandardCharsets.UTF_8);
      out.writeBytes("WPILOG".getBytes(StandardCharsets.US_ASCII));
      le(0x0100, 2);
      le(e.length, 4);
      out.writeBytes(e);
    }

    void le(long v, int n) {
      for (int i = 0; i < n; i++) {
        out.write((int) (v >>> (8 * i)) & 0xff);
      }
    }

    static int width(long v) {
      for (int n = 1; n < 8; n++) {
        if (v >>> (8 * n) == 0) {
          return n;
        }
      }
      return 8;
    }

    void record(int entry, long micros, byte[] payload) {
      int id = width(entry & 0xffffffffL);
      int size = width(payload.length);
      int ts = width(micros);
      out.write((id - 1) | ((size - 1) << 2) | ((ts - 1) << 4));
      le(entry, id);
      le(payload.length, size);
      le(micros, ts);
      out.writeBytes(payload);
    }

    void start(int entry, String name, String type, long micros) {
      ByteBuffer b = ByteBuffer.allocate(64 + name.length() + type.length()).order(ByteOrder.LITTLE_ENDIAN);
      b.put((byte) 0).putInt(entry);
      for (String s : new String[] {name, type, ""}) {
        b.putInt(s.length()).put(s.getBytes(StandardCharsets.UTF_8));
      }
      record(0, micros, Arrays.copyOf(b.array(), b.position()));
    }
  }

  private static ByteBuffer buffer(int n) {
    return ByteBuffer.allocate(n).order(ByteOrder.LITTLE_ENDIAN);
  }

  private static byte[] contents(long log) {
    byte[] all = new byte[0];
    byte[] chunk = new byte[1 << 16];
    int pos = 0;
    int n;
    while ((n = DataLogJNIImpl.copyWriteBuffer(log, chunk, pos)) > 0) {
      all = Arrays.copyOf(all, all.length + n);
      System.arraycopy(chunk, 0, all, all.length - n, n);
      pos += n;
    }
    return all;
  }

  public static void testRecordBytesMatchTheFormat() {
    long log = DataLogJNIImpl.fgCreateMemory("extra");
    Reference ref = new Reference("extra");
    int bool = DataLogJNIImpl.start(log, "/b", "boolean", "", 7 * NS);
    ref.start(1, "/b", "boolean", 7);
    int integer = DataLogJNIImpl.start(log, "/i", "int64", "", 7 * NS);
    ref.start(2, "/i", "int64", 7);
    int flt = DataLogJNIImpl.start(log, "/f", "float", "", 7 * NS);
    ref.start(3, "/f", "float", 7);
    int dbl = DataLogJNIImpl.start(log, "/d", "double", "", 7 * NS);
    ref.start(4, "/d", "double", 7);
    int str = DataLogJNIImpl.start(log, "/s", "string", "", 7 * NS);
    ref.start(5, "/s", "string", 7);
    int[] ids = {bool, integer, flt, dbl, str};
    T.check(Arrays.equals(new int[] {1, 2, 3, 4, 5}, ids), Arrays.toString(ids));

    long[] micros = {0x7f, 0x1234, 0x123456, 0x12345678L, 0x1234567890L, 0x7fffffffffffL};
    for (long m : micros) {
      DataLogJNIImpl.appendBoolean(log, bool, m % 2 == 0, m * NS);
      ref.record(bool, m, new byte[] {(byte) (m % 2 == 0 ? 1 : 0)});
      DataLogJNIImpl.appendInteger(log, integer, -m, m * NS);
      ref.record(integer, m, buffer(8).putLong(-m).array());
      DataLogJNIImpl.appendFloat(log, flt, 0.1f * m, m * NS);
      ref.record(flt, m, buffer(4).putFloat(0.1f * m).array());
      DataLogJNIImpl.appendDouble(log, dbl, -0.0, m * NS);
      ref.record(dbl, m, buffer(8).putDouble(-0.0).array());
      DataLogJNIImpl.appendDouble(log, dbl, Double.NaN, m * NS);
      ref.record(dbl, m, buffer(8).putDouble(Double.NaN).array());
      DataLogJNIImpl.appendString(log, str, "a\u00e9b" + m, m * NS);
      ref.record(str, m, ("a\u00e9b" + m).getBytes(StandardCharsets.UTF_8));
    }

    int arrays = DataLogJNIImpl.start(log, "/a", "double[]", "", NS);
    ref.start(6, "/a", "double[]", 1);
    for (int n : new int[] {0, 1, 31, 32, 10000}) {
      double[] d = new double[n];
      ByteBuffer b = buffer(n * 8);
      for (int i = 0; i < n; i++) {
        d[i] = i * 0.25 - 3;
        b.putDouble(d[i]);
      }
      DataLogJNIImpl.appendDoubleArray(log, arrays, d, 9 * NS);
      ref.record(arrays, 9, b.array());
    }
    long[] longs = {1, -2, Long.MAX_VALUE};
    ByteBuffer lb = buffer(24);
    for (long v : longs) {
      lb.putLong(v);
    }
    DataLogJNIImpl.appendIntegerArray(log, arrays, longs, 9 * NS);
    ref.record(arrays, 9, lb.array());
    float[] floats = {1.5f, -2f, Float.NaN};
    ByteBuffer fb = buffer(12);
    for (float v : floats) {
      fb.putFloat(v);
    }
    DataLogJNIImpl.appendFloatArray(log, arrays, floats, 9 * NS);
    ref.record(arrays, 9, fb.array());
    DataLogJNIImpl.appendBooleanArray(log, arrays, new boolean[] {true, false, true}, 9 * NS);
    ref.record(arrays, 9, new byte[] {1, 0, 1});

    byte[] got = contents(log);
    byte[] want = ref.out.toByteArray();
    T.check(Arrays.equals(want, got), "log bytes differ: " + got.length + " vs " + want.length);
    DataLogJNIImpl.close(log);
  }

  public static void testWideEntryIds() {
    long log = DataLogJNIImpl.fgCreateMemory("");
    Reference ref = new Reference("");
    for (int i = 1; i <= 300; i++) {
      T.eq(i, DataLogJNIImpl.start(log, "/e" + i, "int64", "", NS));
      ref.start(i, "/e" + i, "int64", 1);
    }
    DataLogJNIImpl.appendInteger(log, 300, 5, 2 * NS);
    ref.record(300, 2, buffer(8).putLong(5).array());
    T.check(Arrays.equals(ref.out.toByteArray(), contents(log)), "two byte entry id");
    DataLogJNIImpl.close(log);
  }

  public static void testStoppedAndPausedLogsDropRecords() {
    long log = DataLogJNIImpl.fgCreateMemory("");
    Reference ref = new Reference("");
    int e = DataLogJNIImpl.start(log, "/x", "int64", "", NS);
    ref.start(1, "/x", "int64", 1);
    DataLogJNIImpl.pause(log);
    DataLogJNIImpl.appendInteger(log, e, 1, NS);
    DataLogJNIImpl.resume(log);
    DataLogJNIImpl.appendInteger(log, e, 2, NS);
    ref.record(e, 1, buffer(8).putLong(2).array());
    T.check(Arrays.equals(ref.out.toByteArray(), contents(log)), "paused record dropped");
    DataLogJNIImpl.close(log);
  }

  public static void testUseAfterCloseFails() {
    long log = DataLogJNIImpl.fgCreateMemory("");
    int e = DataLogJNIImpl.start(log, "/x", "int64", "", NS);
    DataLogJNIImpl.appendInteger(log, e, 1, NS);
    DataLogJNIImpl.close(log);
    T.throwsA(NullPointerException.class, () -> DataLogJNIImpl.appendInteger(log, e, 2, NS));
  }
}
