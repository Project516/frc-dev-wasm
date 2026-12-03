package dev.project516.frcdevwasm.shim.vendor.ctre.phoenix6.jni;

import com.ctre.phoenix6.jni.StatusSignalJNI;
import com.ctre.phoenix6.spns.SpnValue;
import dev.project516.frcdevwasm.shim.vendor.ctre.phoenix6.hardware.jni.HardwareJNIImpl;
import dev.project516.frcdevwasm.shim.vendor.ctre.phoenix6.sim.Device;
import dev.project516.frcdevwasm.shim.vendor.ctre.phoenix6.sim.PhoenixSim;
import java.nio.ByteBuffer;
import java.util.HashMap;
import java.util.Map;

/**
 * Status signals report OK with the values of the simulated device. Signals the device does not
 * emulate read zero. Phoenix 6 26.1 passes the CAN bus as a string, so {@code waitForAll} has both
 * overloads.
 */
public final class StatusSignalJNIImpl {
  private static final long WAIT_MILLIS = 4;
  private static final Map<Integer, String> NAMES = new HashMap<>();

  static {
    for (SpnValue spn : SpnValue.values()) {
      NAMES.put(spn.value, spn.name());
    }
  }

  private StatusSignalJNIImpl() {}

  private record Resolved(long key, int generation, Device device, int id, String name) {}

  // Direct mapped by (device hash, spn), so a refresh does no boxing or string switch.
  private static final Resolved[] CACHE = new Resolved[1024];

  private static Resolved resolve(int deviceHash, int spn) {
    long key = ((long) deviceHash << 32) | (spn & 0xffffffffL);
    int slot = (int) ((key * 0x9E3779B97F4A7C15L) >>> 54);
    int generation = PhoenixSim.generation();
    Resolved r = CACHE[slot];
    if (r != null && r.key == key && r.generation == generation) {
      return r;
    }
    HardwareJNIImpl.Device hardware = HardwareJNIImpl.deviceOf(deviceHash);
    String name = NAMES.get(spn);
    if (hardware == null || name == null) {
      return null;
    }
    Device device = PhoenixSim.device(PhoenixSim.typeOf(hardware.model()), hardware.id());
    r = new Resolved(key, generation, device, device.signalId(name), name);
    CACHE[slot] = r;
    return r;
  }

  /** The value of a signal of the simulated device, or NaN when the device does not emulate it. */
  public static double read(int deviceHash, int spn, double now) {
    Resolved r = resolve(deviceHash, spn);
    if (r == null) {
      return Double.NaN;
    }
    return r.id >= 0 ? r.device.signal(r.id, now) : r.device.signal(r.name);
  }

  public static int JNI_RefreshSignal(StatusSignalJNI self, double timeoutSeconds) {
    double now;
    double value;
    synchronized (PhoenixSim.LOCK) {
      now = PhoenixSim.now();
      value = read(self.deviceHash, self.spn, now);
    }
    if (!Double.isNaN(value)) {
      self.value = value;
    }
    self.hwtimeStampSeconds = now;
    self.swtimeStampSeconds = now;
    self.ecutimeStampSeconds = now;
    self.statusCode = 0;
    return 0;
  }

  public static int JNI_WaitForSignal(StatusSignalJNI self, double timeoutSeconds) {
    pause(timeoutSeconds);
    return JNI_RefreshSignal(self, timeoutSeconds);
  }

  public static int JNI_WaitForAll(ByteBuffer network, double timeoutSeconds, StatusSignalJNI[] signals) {
    return waitForAll(timeoutSeconds, signals);
  }

  public static int JNI_WaitForAll(String network, double timeoutSeconds, StatusSignalJNI[] signals) {
    return waitForAll(timeoutSeconds, signals);
  }

  private static int waitForAll(double timeoutSeconds, StatusSignalJNI[] signals) {
    pause(timeoutSeconds);
    for (StatusSignalJNI signal : signals) {
      JNI_RefreshSignal(signal, timeoutSeconds);
    }
    return 0;
  }

  /** A real wait blocks until fresh data, so a loop that waits does not spin. */
  private static void pause(double timeoutSeconds) {
    long millis = Math.min(WAIT_MILLIS, (long) (timeoutSeconds * 1000));
    if (millis > 0) {
      try {
        Thread.sleep(millis);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
      }
    }
  }
}
