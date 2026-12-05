package dev.project516.frcdevwasm.shim.test;

import dev.project516.frcdevwasm.shim.networktables.NetworkTablesJNIImpl;
import dev.project516.frcdevwasm.shim.networktables.NtBridge;
import java.util.ArrayList;
import java.util.List;

/** Bridge mirroring: nt.* messages out, nt.set in. */
public final class NtBridgeTest {
  private static final int T_DOUBLE = 0x02;

  private static List<String> attach(int inst) {
    List<String> out = new ArrayList<>();
    NtBridge.bind(inst);
    NtBridge.setSink(m -> {
      synchronized (out) {
        out.add(m);
      }
    });
    return out;
  }

  private static List<String> take(List<String> out) {
    NtBridge.flush();
    synchronized (out) {
      List<String> copy = new ArrayList<>(out);
      out.clear();
      return copy;
    }
  }

  private static int id(int topicHandle) {
    return topicHandle & 0xfffff;
  }

  public static void testNothingBeforeHello() {
    int inst = NetworkTablesJNIImpl.createInstance();
    List<String> out = attach(inst);
    int e = NetworkTablesJNIImpl.getEntry(inst, "/x");
    NetworkTablesJNIImpl.setDouble(e, 0, 1);
    T.eq(0, take(out).size(), "silent until hello");
    NtBridge.setSink(null);
    NetworkTablesJNIImpl.destroyInstance(inst);
  }

  public static void testHelloResendsState() {
    int inst = NetworkTablesJNIImpl.createInstance();
    int e = NetworkTablesJNIImpl.getEntry(inst, "/SmartDashboard/x");
    NetworkTablesJNIImpl.setDouble(e, 0, 1.5);
    NetworkTablesJNIImpl.setTopicPersistent(NetworkTablesJNIImpl.getTopic(inst, "/SmartDashboard/x"), true);
    List<String> out = attach(inst);
    NtBridge.handleMessage("hello", "{}");
    List<String> m = take(out);
    int id = id(NetworkTablesJNIImpl.getTopic(inst, "/SmartDashboard/x"));
    T.eq(2, m.size(), "announce and value: " + m);
    T.eq("{\"type\":\"nt.announce\",\"device\":\"\",\"data\":{\"id\":" + id
        + ",\"name\":\"/SmartDashboard/x\",\"type\":\"double\",\"properties\":{\"persistent\":true}}}", m.get(0));
    T.check(m.get(1).startsWith("{\"type\":\"nt.value\",\"device\":\"\",\"data\":{\"id\":" + id + ",\"ts\":"), m.get(1));
    T.check(m.get(1).endsWith(",\"value\":1.5}}"), m.get(1));
    NtBridge.handleMessage("hello", "{}");
    T.eq(2, take(out).size(), "full resend on every hello");
    NtBridge.setSink(null);
    NetworkTablesJNIImpl.destroyInstance(inst);
  }

  public static void testLiveUpdates() {
    int inst = NetworkTablesJNIImpl.createInstance();
    List<String> out = attach(inst);
    NtBridge.handleMessage("hello", "{}");
    take(out);
    int topic = NetworkTablesJNIImpl.getTopic(inst, "/live");
    int pub = NetworkTablesJNIImpl.publish(topic, T_DOUBLE, "double", null);
    NetworkTablesJNIImpl.setDouble(pub, 0, 1);
    NetworkTablesJNIImpl.setDouble(pub, 0, 1);
    NetworkTablesJNIImpl.setDouble(pub, 0, 2);
    List<String> m = take(out);
    T.eq(2, m.size(), "announce plus one coalesced value: " + m);
    T.check(m.get(0).contains("\"nt.announce\"") && m.get(0).contains("\"name\":\"/live\""), m.get(0));
    T.check(m.get(1).endsWith(",\"value\":2.0}}"), "latest value only: " + m.get(1));
    NetworkTablesJNIImpl.setDouble(pub, 0, 2);
    T.eq(0, take(out).size(), "duplicates not sent");
    NetworkTablesJNIImpl.setTopicProperty(topic, "k", "\"v\"");
    m = take(out);
    T.eq(1, m.size());
    T.eq("{\"type\":\"nt.properties\",\"device\":\"\",\"data\":{\"name\":\"/live\",\"properties\":{\"k\":\"v\"}}}", m.get(0));
    NetworkTablesJNIImpl.unpublish(pub);
    m = take(out);
    T.eq(1, m.size());
    T.eq("{\"type\":\"nt.unannounce\",\"device\":\"\",\"data\":{\"id\":" + id(topic) + ",\"name\":\"/live\"}}", m.get(0));
    NtBridge.setSink(null);
    NetworkTablesJNIImpl.destroyInstance(inst);
  }

  public static void testFlushLocalKeepsEachLoopsValue() {
    int inst = NetworkTablesJNIImpl.createInstance();
    List<String> out = attach(inst);
    NtBridge.handleMessage("hello", "{}");
    take(out);
    int topic = NetworkTablesJNIImpl.getTopic(inst, "/loop");
    int pub = NetworkTablesJNIImpl.publish(topic, T_DOUBLE, "double", null);
    NetworkTablesJNIImpl.setDouble(pub, 0, 1);
    NetworkTablesJNIImpl.flushLocal(inst);
    NetworkTablesJNIImpl.setDouble(pub, 0, 2);
    NetworkTablesJNIImpl.setDouble(pub, 0, 3);
    NetworkTablesJNIImpl.flushLocal(inst);
    NetworkTablesJNIImpl.setDouble(pub, 0, 4);
    List<String> m = take(out);
    T.eq(4, m.size(), "announce and the last value of each loop: " + m);
    T.check(m.get(1).endsWith(",\"value\":1.0}}"), m.get(1));
    T.check(m.get(2).endsWith(",\"value\":3.0}}"), m.get(2));
    T.check(m.get(3).endsWith(",\"value\":4.0}}"), m.get(3));
    NetworkTablesJNIImpl.flushLocal(inst);
    NtBridge.handleMessage("hello", "{}");
    NetworkTablesJNIImpl.setDouble(pub, 0, 5);
    m = take(out);
    T.eq(2, m.size(), "the resent value merges with one of the same loop: " + m);
    T.check(m.get(1).endsWith(",\"value\":5.0}}"), m.get(1));
    NtBridge.setSink(null);
    NetworkTablesJNIImpl.destroyInstance(inst);
  }

  public static void testValueTypesOnTheWire() {
    int inst = NetworkTablesJNIImpl.createInstance();
    List<String> out = attach(inst);
    NtBridge.handleMessage("hello", "{}");
    NetworkTablesJNIImpl.setString(NetworkTablesJNIImpl.getEntry(inst, "/s"), 0, "a\"b");
    NetworkTablesJNIImpl.setBoolean(NetworkTablesJNIImpl.getEntry(inst, "/b"), 0, true);
    NetworkTablesJNIImpl.setInteger(NetworkTablesJNIImpl.getEntry(inst, "/i"), 0, -5);
    NetworkTablesJNIImpl.setDoubleArray(NetworkTablesJNIImpl.getEntry(inst, "/da"), 0, new double[] {1, 2.5});
    NetworkTablesJNIImpl.setStringArray(NetworkTablesJNIImpl.getEntry(inst, "/sa"), 0, new String[] {"x", "y"});
    NetworkTablesJNIImpl.setRaw(NetworkTablesJNIImpl.getEntry(inst, "/raw"), 0, new byte[] {1, 2, 3}, 0, 3);
    NetworkTablesJNIImpl.setDouble(NetworkTablesJNIImpl.getEntry(inst, "/nan"), 0, Double.NaN);
    String all = String.join("\n", take(out));
    T.check(all.contains("\"value\":\"a\\\"b\"}"), all);
    T.check(all.contains("\"value\":true}"), all);
    T.check(all.contains("\"value\":-5}"), all);
    T.check(all.contains("\"value\":[1.0,2.5]}"), all);
    T.check(all.contains("\"value\":[\"x\",\"y\"]}"), all);
    T.check(all.contains("\"value\":\"AQID\"}"), "raw is base64: " + all);
    T.check(all.contains("\"value\":null}"), "NaN is null: " + all);
    NtBridge.setSink(null);
    NetworkTablesJNIImpl.destroyInstance(inst);
  }

  /** wpi::json double text as the page always got it: Double.toString with its exponent rewritten. */
  private static String referenceNumber(double d) {
    if (Double.isNaN(d) || Double.isInfinite(d)) {
      return "null";
    }
    String t = Double.toString(d);
    int e = t.indexOf('E');
    if (e < 0) {
      return t;
    }
    int exp = Integer.parseInt(t.substring(e + 1));
    if (exp >= 0 && exp < 15) {
      String plain = new java.math.BigDecimal(t).toPlainString();
      return plain.contains(".") ? plain : plain + ".0";
    }
    String mant = t.substring(0, e);
    if (mant.endsWith(".0")) {
      mant = mant.substring(0, mant.length() - 2);
    }
    int abs = Math.abs(exp);
    return mant + "e" + (exp < 0 ? "-" : "+") + (abs < 10 ? "0" : "") + abs;
  }

  private static String referenceString(String s) {
    StringBuilder sb = new StringBuilder("\"");
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      switch (c) {
        case '"' -> sb.append("\\\"");
        case '\\' -> sb.append("\\\\");
        case '\b' -> sb.append("\\b");
        case '\f' -> sb.append("\\f");
        case '\n' -> sb.append("\\n");
        case '\r' -> sb.append("\\r");
        case '\t' -> sb.append("\\t");
        default -> sb.append(c < 0x20 ? String.format("\\u%04x", (int) c) : String.valueOf(c));
      }
    }
    return sb.append('"').toString();
  }

  private static String lastValue(List<String> messages) {
    String m = messages.get(messages.size() - 1);
    int at = m.indexOf(",\"value\":");
    return m.substring(at + ",\"value\":".length(), m.length() - 2);
  }

  public static void testNumbersAndStringsOnTheWire() {
    int inst = NetworkTablesJNIImpl.createInstance();
    List<String> out = attach(inst);
    NtBridge.handleMessage("hello", "{}");
    double[] doubles = {
      0.0, -0.0, 1.0, -1.0, 0.1, -0.1, 2.5, 1e-5, 1e-300, 1e20, -1e20, 123456789.0, 12345678.9, 1e7, 1e14,
      999999999999999.0, 1e15, 1e16, 4.9e-324, Double.MAX_VALUE, (double) Long.MAX_VALUE, 9007199254740993.0,
      Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY
    };
    for (int i = 0; i < doubles.length; i++) {
      NetworkTablesJNIImpl.setDouble(NetworkTablesJNIImpl.getEntry(inst, "/n/" + i), 0, doubles[i]);
      List<String> m = take(out);
      T.eq(referenceNumber(doubles[i]), lastValue(m), "double " + doubles[i] + ": " + m);
    }
    java.util.Random random = new java.util.Random(516);
    double[] many = new double[400];
    StringBuilder expected = new StringBuilder("[");
    for (int i = 0; i < many.length; i++) {
      many[i] = switch (i % 4) {
        case 0 -> random.nextInt(2000000) - 1000000;
        case 1 -> random.nextDouble() * 1000;
        case 2 -> Double.longBitsToDouble(random.nextLong());
        default -> random.nextGaussian() * Math.pow(10, random.nextInt(40) - 20);
      };
      expected.append(i > 0 ? "," : "").append(referenceNumber(many[i]));
    }
    NetworkTablesJNIImpl.setDoubleArray(NetworkTablesJNIImpl.getEntry(inst, "/many"), 0, many);
    T.eq(expected.append(']').toString(), lastValue(take(out)), "double array");

    float[] floats = {0f, -0f, 1f, 0.1f, 1e10f, 1e-10f, Float.NaN, Float.MAX_VALUE, 16777216f};
    expected = new StringBuilder("[");
    for (int i = 0; i < floats.length; i++) {
      expected.append(i > 0 ? "," : "").append(referenceNumber(floats[i]));
    }
    NetworkTablesJNIImpl.setFloatArray(NetworkTablesJNIImpl.getEntry(inst, "/floats"), 0, floats);
    T.eq(expected.append(']').toString(), lastValue(take(out)), "float array");

    String[] strings = {"", "plain", "a\"b\\c", "line\nbreak\ttab\r", "\u0001\u001f\b\f", "caf\u00e9 \u4e2d", "x".repeat(300)};
    for (int i = 0; i < strings.length; i++) {
      NetworkTablesJNIImpl.setString(NetworkTablesJNIImpl.getEntry(inst, "/s/" + i), 0, strings[i]);
      T.eq(referenceString(strings[i]), lastValue(take(out)), "string " + i);
    }
    NetworkTablesJNIImpl.setStringArray(NetworkTablesJNIImpl.getEntry(inst, "/sa"), 0, strings);
    expected = new StringBuilder("[");
    for (int i = 0; i < strings.length; i++) {
      expected.append(i > 0 ? "," : "").append(referenceString(strings[i]));
    }
    T.eq(expected.append(']').toString(), lastValue(take(out)), "string array");
    NtBridge.setSink(null);
    NetworkTablesJNIImpl.destroyInstance(inst);
  }

  public static void testNtSetFromPage() {
    int inst = NetworkTablesJNIImpl.createInstance();
    List<String> out = attach(inst);
    NtBridge.handleMessage("hello", "{}");
    int e = NetworkTablesJNIImpl.getEntry(inst, "/SmartDashboard/gain");
    NetworkTablesJNIImpl.setDouble(e, 0, 1.0);
    take(out);

    NtBridge.handleMessage("nt.set", "{\"name\":\"/SmartDashboard/gain\",\"type\":\"double\",\"value\":2.0}");
    T.eq(2.0, NetworkTablesJNIImpl.getDouble(e, 0), "page value overwrote the local one");
    T.eq(0, take(out).size(), "page writes are not echoed");
    NetworkTablesJNIImpl.setDouble(e, 0, 3.0);
    T.eq(3.0, NetworkTablesJNIImpl.getDouble(e, 0), "local write wins afterwards");
    T.eq(1, take(out).size(), "local write mirrored");

    NtBridge.handleMessage("nt.set", "{\"name\":\"/fromPage/s\",\"type\":\"string\",\"value\":\"hi\"}");
    int s = NetworkTablesJNIImpl.getEntry(inst, "/fromPage/s");
    T.eq("hi", NetworkTablesJNIImpl.getString(s, ""), "new topic created by the page");
    T.check(NetworkTablesJNIImpl.getTopicExists(NetworkTablesJNIImpl.getTopic(inst, "/fromPage/s")), "topic exists");
    List<String> m = take(out);
    T.check(m.size() == 1 && m.get(0).contains("\"nt.announce\"") && m.get(0).contains("\"type\":\"string\""), "announce for new topic: " + m);

    NtBridge.handleMessage("nt.set", "{\"name\":\"/fromPage/arr\",\"type\":\"double[]\",\"value\":[1,2,3]}");
    T.eq(new double[] {1, 2, 3}, NetworkTablesJNIImpl.getDoubleArray(NetworkTablesJNIImpl.getEntry(inst, "/fromPage/arr"), null));
    NtBridge.handleMessage("nt.set", "{\"name\":\"/fromPage/raw\",\"type\":\"struct:Pose2d\",\"value\":\"AQID\"}");
    T.eq(new byte[] {1, 2, 3}, NetworkTablesJNIImpl.getRaw(NetworkTablesJNIImpl.getEntry(inst, "/fromPage/raw"), null));
    T.eq("struct:Pose2d", NetworkTablesJNIImpl.getTopicTypeString(NetworkTablesJNIImpl.getTopic(inst, "/fromPage/raw")));
    take(out);

    // wrong value type and malformed json are ignored
    NtBridge.handleMessage("nt.set", "{\"name\":\"/fromPage/s\",\"type\":\"double\",\"value\":\"oops\"}");
    NtBridge.handleMessage("nt.set", "not json");
    T.eq("hi", NetworkTablesJNIImpl.getString(s, ""));
    NtBridge.setSink(null);
    NetworkTablesJNIImpl.destroyInstance(inst);
  }

  public static void testPageSetReachesListeners() {
    int inst = NetworkTablesJNIImpl.createInstance();
    NtBridge.bind(inst);
    int poller = NetworkTablesJNIImpl.createListenerPoller(inst);
    NetworkTablesJNIImpl.addListener(poller, new String[] {"/"}, 0x40 | 0x80);
    NtBridge.handleMessage("nt.set", "{\"name\":\"/p\",\"type\":\"double\",\"value\":4}");
    var ev = NetworkTablesJNIImpl.readListenerQueue(null, poller);
    T.eq(1, ev.length);
    T.eq(4.0, ev[0].valueData.value.getValue());
    T.check(ev[0].valueData.value.getTime() > 0, "timestamped");
    NetworkTablesJNIImpl.destroyInstance(inst);
  }
}
