package dev.project516.frcdevwasm.shim.vendor.littletonrobotics.conduit;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.littletonrobotics.conduit.schema.CoreInputs;
import org.wpilib.util.AlertDataJNI;
import org.wpilib.util.AlertDataJNI.AlertInfo;

/**
 * Port of conduit's alert_reader.cc: serializes the alert groups that changed since the last capture.
 * alert_reader.h describes the buffer layout.
 */
final class AlertReader {
  private static final Comparator<AlertInfo> NEWEST_FIRST =
      Comparator.comparingLong((AlertInfo a) -> a.activeStartTime).reversed().thenComparing(a -> a.text);

  /** The texts of a group's active alerts, by level. */
  private record Group(List<String> high, List<String> medium, List<String> low) {
    Group() {
      this(new ArrayList<>(), new ArrayList<>(), new ArrayList<>());
    }

    List<String> level(int level) {
      return switch (level) {
        case AlertDataJNI.LEVEL_HIGH -> high;
        case AlertDataJNI.LEVEL_MEDIUM -> medium;
        default -> low;
      };
    }
  }

  private Map<String, Group> groups = new TreeMap<>();
  private ByteBuffer buffer;
  private int bufferVersion;
  private long generation;

  void read(CoreInputs inputs) {
    AlertInfo[] alerts = AlertDataJNI.getAlerts();
    if (alerts.length == 0 && groups.isEmpty()) {
      return;
    }
    Arrays.sort(alerts, NEWEST_FIRST);
    Map<String, Group> current = new TreeMap<>();
    // A group whose alerts are all gone is reported empty
    for (String name : groups.keySet()) {
      current.put(name, new Group());
    }
    for (AlertInfo alert : alerts) {
      Group group = current.computeIfAbsent(alert.group, name -> new Group());
      if (alert.activeStartTime != 0) {
        group.level(alert.level).add(alert.text);
      }
    }
    Map<String, Group> changed = new TreeMap<>(current);
    changed.entrySet().removeIf(e -> e.getValue().equals(groups.get(e.getKey())));
    groups = current;
    if (changed.isEmpty()) {
      return;
    }

    List<byte[]> strings = new ArrayList<>();
    int size = Integer.BYTES;
    for (Map.Entry<String, Group> e : changed.entrySet()) {
      size += Integer.BYTES * 3 + encode(e.getKey(), strings);
      for (int level = 0; level < 3; level++) {
        for (String text : e.getValue().level(level)) {
          size += encode(text, strings);
        }
      }
    }
    if (buffer == null || buffer.capacity() < size) {
      buffer = ByteBuffer.allocateDirect(size * 2).order(ByteOrder.LITTLE_ENDIAN);
      inputs.mutateAlertsBufferVersion(++bufferVersion);
    }
    buffer.clear();
    buffer.putInt(changed.size());
    int next = 0;
    for (Group group : changed.values()) {
      put(strings.get(next++));
      for (int level = 0; level < 3; level++) {
        int count = group.level(level).size();
        buffer.putInt(count);
        for (int i = 0; i < count; i++) {
          put(strings.get(next++));
        }
      }
    }
    inputs.mutateAlertsBufferSize(size);
    inputs.mutateAlertsGeneration(++generation);
  }

  ByteBuffer buffer() {
    return buffer;
  }

  private static int encode(String s, List<byte[]> strings) {
    byte[] bytes = s.getBytes(StandardCharsets.UTF_8);
    strings.add(bytes);
    return Integer.BYTES + bytes.length;
  }

  private void put(byte[] bytes) {
    buffer.putInt(bytes.length);
    buffer.put(bytes);
  }
}
