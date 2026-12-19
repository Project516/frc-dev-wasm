package dev.project516.frcdevwasm.sim;

import static org.wpilib.hardware.hal.can.CANJNI.CAN_BUS_MODE_CLASSIC;

/** Simulation data of the Systemcore (hal/src/main/native/sim/mockdata/SystemcoreData.cpp). */
public final class SystemcoreData {
  private static final SystemcoreData INSTANCE = new SystemcoreData();

  private static final int MAX_SERIAL_LENGTH = 16;
  public static final int NUM_CAN_BUSES = 5;
  // Plausible free space on a Systemcore, and large enough to need 64 bits
  private static final long DEFAULT_RAM_AVAILABLE = 3L * 1024 * 1024 * 1024;
  private static final long DEFAULT_STORAGE_AVAILABLE = 4L * 1024 * 1024 * 1024;

  public final DoubleValue vInVoltage = new DoubleValue("VInVoltage", 12.0);
  public final DoubleValue userCurrent3V3 = new DoubleValue("UserCurrent3V3");
  public final BoolValue userActive3V3 = new BoolValue("UserActive3V3", true);
  public final IntValue userFaults3V3 = new IntValue("UserFaults3V3");
  public final DoubleValue brownoutVoltage = new DoubleValue("BrownoutVoltage", 6.75);
  public final DoubleValue brownoutRecoveryVoltage =
      new DoubleValue("BrownoutRecoveryVoltage", 7.25);
  public final DoubleValue cpuTemp = new DoubleValue("CPUTemp", 45.0);
  public final IntValue teamNumber = new IntValue("TeamNumber");
  public final IntValue[] canBusMode = new IntValue[NUM_CAN_BUSES];
  public final DoubleValue cpuUtilization = new DoubleValue("CPUUtilization");
  public final LongValue ramAvailable = new LongValue("RAMAvailable", DEFAULT_RAM_AVAILABLE);
  public final LongValue storageAvailable =
      new LongValue("StorageAvailable", DEFAULT_STORAGE_AVAILABLE);
  public final IntValue brownoutCount = new IntValue("BrownoutCount");

  private String serialNumber = "";

  private final Ws.Device ws = new Ws.Device("Systemcore", "");

  private SystemcoreData() {
    for (int i = 0; i < NUM_CAN_BUSES; i++) {
      canBusMode[i] = IntValue.asEnum("CANBusMode", CAN_BUS_MODE_CLASSIC);
    }
    bindWs();
  }

  private void bindWs() {
    ws.bindEcho(">vin_voltage", vInVoltage)
        .bindEcho(">3v3_current", userCurrent3V3)
        .bindEcho(">3v3_active", userActive3V3)
        .bindEcho(">3v3_faults", userFaults3V3);
  }

  public static SystemcoreData get() {
    return INSTANCE;
  }

  static Ws.Device ws(String id) {
    return INSTANCE.ws;
  }

  public synchronized String getSerialNumber() {
    return serialNumber;
  }

  public synchronized void setSerialNumber(String value) {
    serialNumber = value.length() > MAX_SERIAL_LENGTH ? value.substring(0, MAX_SERIAL_LENGTH) : value;
  }

  public void reset() {
    vInVoltage.reset(12.0);
    userCurrent3V3.reset(0.0);
    userActive3V3.reset(true);
    userFaults3V3.reset(0);
    brownoutVoltage.reset(6.75);
    brownoutRecoveryVoltage.reset(7.25);
    cpuTemp.reset(45.0);
    teamNumber.reset(0);
    for (IntValue mode : canBusMode) {
      mode.reset(CAN_BUS_MODE_CLASSIC);
    }
    cpuUtilization.reset(0.0);
    ramAvailable.reset(DEFAULT_RAM_AVAILABLE);
    storageAvailable.reset(DEFAULT_STORAGE_AVAILABLE);
    brownoutCount.reset(0);
    synchronized (this) {
      serialNumber = "";
    }
    ws.rebind();
  }
}
