package dev.project516.frcdevwasm.shim.vendor.revrobotics.sim;

import dev.project516.frcdevwasm.sim.DriverStationData;
import dev.project516.frcdevwasm.sim.SimTime;
import dev.project516.frcdevwasm.sim.SystemcoreData;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.DoubleSupplier;

/**
 * The simulated REV devices of the robot program and the battery they share. REVLib's native
 * simulator steps every device a millisecond at a time on the HAL clock. Here the devices catch up
 * to that clock whenever the program touches one. Every JNI entry point holds {@link #LOCK}.
 */
public final class RevSim {
  public static final Object LOCK = new Object();

  public static final int OK = 0;
  public static final int DUPLICATE_CAN_ID = 18;
  public static final int CANNOT_PERSIST_WHILE_ENABLED = 26;

  private static final long TICK_NANOS = 1_000_000;
  // Behind by more than this on a running clock, the program was not looking, and time is skipped
  private static final long MAX_LIVE_TICKS = 100;
  // How often the Sim GUI's values change on a running clock. Each write runs callbacks.
  private static final long SHOW_NANOS = 20_000_000;
  private static final double DEFAULT_VOLTS = 12;
  private static final double DEFAULT_OHMS = 0.02;

  private static final Map<Long, Spark> SPARKS = new HashMap<>();
  // In order of creation, for the ticks
  private static final List<Spark> ORDER = new ArrayList<>();
  private static final Map<Integer, DoubleSupplier> LOADS = new HashMap<>();
  private static long nextHandle = 1;
  private static int nextLoad = 1;
  private static long lastTick;
  private static long lastShown;
  private static boolean syncing;

  private static double nominalVolts = DEFAULT_VOLTS;
  private static double ohms = DEFAULT_OHMS;
  private static double totalAmps;
  private static boolean writesInputVoltage = true;

  private RevSim() {}

  public static long nextHandle() {
    synchronized (LOCK) {
      return nextHandle++;
    }
  }

  /** The time of a status frame, microseconds. */
  public static long timestamp() {
    return SimTime.now() / 1000;
  }

  /** The device behind a handle at the present time, or null when it is closed. */
  public static Spark spark(long handle) {
    sync();
    return SPARKS.get(handle);
  }

  static Spark find(int bus, int id) {
    for (int i = 0; i < ORDER.size(); i++) {
      Spark spark = ORDER.get(i);
      if (spark.bus == bus && spark.id == id) {
        return spark;
      }
    }
    return null;
  }

  public static long handleOf(int bus, int id) {
    Spark spark = find(bus, id);
    return spark == null ? 0 : spark.handle;
  }

  public static long create(int bus, int id, int motorType, int model) {
    sync();
    if (ORDER.isEmpty()) {
      lastTick = SimTime.now();
    }
    Spark spark = new Spark(nextHandle(), bus, id, motorType, model);
    SPARKS.put(spark.handle, spark);
    ORDER.add(spark);
    return spark.handle;
  }

  public static void close(long handle) {
    Spark spark = SPARKS.remove(handle);
    if (spark != null) {
      ORDER.remove(spark);
      spark.close();
    }
  }

  public static int deviceCount() {
    return ORDER.size();
  }

  /** Steps the devices up to the HAL clock. */
  public static void sync() {
    if (syncing || ORDER.isEmpty()) {
      return;
    }
    long now = SimTime.now();
    long ticks = (now - lastTick) / TICK_NANOS;
    if (ticks == 0) {
      return;
    }
    if (ticks < 0) {
      lastTick = now;
      return;
    }
    lastTick += ticks * TICK_NANOS;
    if (ticks > MAX_LIVE_TICKS && !SimTime.isPaused()) {
      ticks = MAX_LIVE_TICKS;
    }
    syncing = true;
    try {
      boolean enabled = DriverStationData.get().robotEnabled();
      for (int i = 0; i < ORDER.size(); i++) {
        ORDER.get(i).readEdits();
      }
      for (long t = 0; t < ticks; t++) {
        tick(enabled);
      }
      for (int i = 0; i < ORDER.size(); i++) {
        ORDER.get(i).publish();
      }
      if (now - lastShown < SHOW_NANOS && !SimTime.isPaused()) {
        return;
      }
      lastShown = now;
      for (int i = 0; i < ORDER.size(); i++) {
        ORDER.get(i).show();
      }
      if (writesInputVoltage) {
        SystemcoreData.get().vInVoltage.set(loadedVolts());
      }
    } finally {
      syncing = false;
    }
  }

  private static void tick(boolean enabled) {
    double volts = loadedVolts();
    double amps = 0;
    for (int i = 0; i < ORDER.size(); i++) {
      Spark spark = ORDER.get(i);
      spark.tick(volts, enabled);
      amps += spark.supplyAmps();
    }
    for (DoubleSupplier load : LOADS.values()) {
      amps += load.getAsDouble();
    }
    totalAmps = amps;
  }

  // battery

  public static double loadedVolts() {
    if (!writesInputVoltage) {
      return SystemcoreData.get().vInVoltage.get();
    }
    return Math.max(0, nominalVolts - ohms * totalAmps);
  }

  public static double nominalVolts() {
    return nominalVolts;
  }

  public static void setNominalVolts(double volts) {
    nominalVolts = volts > 0 ? volts : DEFAULT_VOLTS;
  }

  public static double ohms() {
    return ohms;
  }

  public static void setOhms(double value) {
    ohms = Math.max(0, value);
  }

  public static double totalAmps() {
    return totalAmps;
  }

  public static int addLoad(DoubleSupplier amps) {
    LOADS.put(nextLoad, amps);
    return nextLoad++;
  }

  public static void removeLoad(int id) {
    LOADS.remove(id);
  }

  public static boolean writesInputVoltage() {
    return writesInputVoltage;
  }

  public static void setWritesInputVoltage(boolean enabled) {
    writesInputVoltage = enabled;
  }

  public static void reset() {
    nominalVolts = DEFAULT_VOLTS;
    ohms = DEFAULT_OHMS;
    totalAmps = 0;
    writesInputVoltage = true;
    LOADS.clear();
  }
}
