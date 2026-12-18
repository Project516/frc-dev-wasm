package dev.project516.frcdevwasm.shim.hardware.hal.simulation;

import dev.project516.frcdevwasm.sim.IntValue;
import dev.project516.frcdevwasm.sim.Sim;
import dev.project516.frcdevwasm.sim.SystemcoreData;
import org.wpilib.hardware.hal.can.CANJNI;
import org.wpilib.hardware.hal.simulation.NotifyCallback;

/** HALSIM data access (SystemcoreDataJNI.cpp and mockdata/SystemcoreData.cpp). */
public final class SystemcoreDataJNIImpl {
  private SystemcoreDataJNIImpl() {}

  private static SystemcoreData d() {
    Sim.ensureInitialized();
    return SystemcoreData.get();
  }

  public static int registerVInVoltageCallback(NotifyCallback callback, boolean initialNotify) {
    return d().vInVoltage.register(callback, initialNotify);
  }

  public static void cancelVInVoltageCallback(int uid) {
    d().vInVoltage.cancel(uid);
  }

  public static double getVInVoltage() {
    return d().vInVoltage.get();
  }

  public static void setVInVoltage(double value) {
    d().vInVoltage.set(value);
  }

  public static int registerUserCurrent3V3Callback(NotifyCallback callback, boolean initialNotify) {
    return d().userCurrent3V3.register(callback, initialNotify);
  }

  public static void cancelUserCurrent3V3Callback(int uid) {
    d().userCurrent3V3.cancel(uid);
  }

  public static double getUserCurrent3V3() {
    return d().userCurrent3V3.get();
  }

  public static void setUserCurrent3V3(double value) {
    d().userCurrent3V3.set(value);
  }

  public static int registerUserActive3V3Callback(NotifyCallback callback, boolean initialNotify) {
    return d().userActive3V3.register(callback, initialNotify);
  }

  public static void cancelUserActive3V3Callback(int uid) {
    d().userActive3V3.cancel(uid);
  }

  public static boolean getUserActive3V3() {
    return d().userActive3V3.get();
  }

  public static void setUserActive3V3(boolean value) {
    d().userActive3V3.set(value);
  }

  public static int registerUserFaults3V3Callback(NotifyCallback callback, boolean initialNotify) {
    return d().userFaults3V3.register(callback, initialNotify);
  }

  public static void cancelUserFaults3V3Callback(int uid) {
    d().userFaults3V3.cancel(uid);
  }

  public static int getUserFaults3V3() {
    return d().userFaults3V3.get();
  }

  public static void setUserFaults3V3(int value) {
    d().userFaults3V3.set(value);
  }

  public static int registerBrownoutVoltageCallback(NotifyCallback callback, boolean initialNotify) {
    return d().brownoutVoltage.register(callback, initialNotify);
  }

  public static void cancelBrownoutVoltageCallback(int uid) {
    d().brownoutVoltage.cancel(uid);
  }

  public static double getBrownoutVoltage() {
    return d().brownoutVoltage.get();
  }

  public static void setBrownoutVoltage(double value) {
    d().brownoutVoltage.set(value);
  }

  public static int registerBrownoutRecoveryVoltageCallback(NotifyCallback callback, boolean initialNotify) {
    return d().brownoutRecoveryVoltage.register(callback, initialNotify);
  }

  public static void cancelBrownoutRecoveryVoltageCallback(int uid) {
    d().brownoutRecoveryVoltage.cancel(uid);
  }

  public static double getBrownoutRecoveryVoltage() {
    return d().brownoutRecoveryVoltage.get();
  }

  public static void setBrownoutRecoveryVoltage(double value) {
    d().brownoutRecoveryVoltage.set(value);
  }

  public static int registerCPUTempCallback(NotifyCallback callback, boolean initialNotify) {
    return d().cpuTemp.register(callback, initialNotify);
  }

  public static void cancelCPUTempCallback(int uid) {
    d().cpuTemp.cancel(uid);
  }

  public static double getCPUTemp() {
    return d().cpuTemp.get();
  }

  public static void setCPUTemp(double value) {
    d().cpuTemp.set(value);
  }

  public static int registerTeamNumberCallback(NotifyCallback callback, boolean initialNotify) {
    return d().teamNumber.register(callback, initialNotify);
  }

  public static void cancelTeamNumberCallback(int uid) {
    d().teamNumber.cancel(uid);
  }

  public static int getTeamNumber() {
    return d().teamNumber.get();
  }

  public static void setTeamNumber(int value) {
    d().teamNumber.set(value);
  }

  public static int registerCPUUtilizationCallback(NotifyCallback callback, boolean initialNotify) {
    return d().cpuUtilization.register(callback, initialNotify);
  }

  public static void cancelCPUUtilizationCallback(int uid) {
    d().cpuUtilization.cancel(uid);
  }

  public static double getCPUUtilization() {
    return d().cpuUtilization.get();
  }

  public static void setCPUUtilization(double value) {
    d().cpuUtilization.set(value);
  }

  public static int registerRAMAvailableCallback(NotifyCallback callback, boolean initialNotify) {
    return d().ramAvailable.register(callback, initialNotify);
  }

  public static void cancelRAMAvailableCallback(int uid) {
    d().ramAvailable.cancel(uid);
  }

  public static long getRAMAvailable() {
    return d().ramAvailable.get();
  }

  public static void setRAMAvailable(long value) {
    d().ramAvailable.set(value);
  }

  public static int registerStorageAvailableCallback(NotifyCallback callback, boolean initialNotify) {
    return d().storageAvailable.register(callback, initialNotify);
  }

  public static void cancelStorageAvailableCallback(int uid) {
    d().storageAvailable.cancel(uid);
  }

  public static long getStorageAvailable() {
    return d().storageAvailable.get();
  }

  public static void setStorageAvailable(long value) {
    d().storageAvailable.set(value);
  }

  public static int registerBrownoutCountCallback(NotifyCallback callback, boolean initialNotify) {
    return d().brownoutCount.register(callback, initialNotify);
  }

  public static void cancelBrownoutCountCallback(int uid) {
    d().brownoutCount.cancel(uid);
  }

  public static int getBrownoutCount() {
    return d().brownoutCount.get();
  }

  public static void setBrownoutCount(int value) {
    d().brownoutCount.set(value);
  }

  // Out-of-range buses are ignored, as HALSIM_*SystemcoreCANBusMode* does
  private static IntValue canBus(int busId) {
    return busId >= 0 && busId < SystemcoreData.NUM_CAN_BUSES ? d().canBusMode[busId] : null;
  }

  public static int registerCANBusModeCallback(
      int busId, NotifyCallback callback, boolean initialNotify) {
    IntValue mode = canBus(busId);
    return mode == null ? 0 : mode.register(callback, initialNotify);
  }

  public static void cancelCANBusModeCallback(int busId, int uid) {
    IntValue mode = canBus(busId);
    if (mode != null) {
      mode.cancel(uid);
    }
  }

  public static int getCANBusMode(int busId) {
    IntValue mode = canBus(busId);
    return mode == null ? CANJNI.CAN_BUS_MODE_UNKNOWN : mode.get();
  }

  public static void setCANBusMode(int busId, int mode) {
    IntValue value = canBus(busId);
    if (value != null) {
      value.set(mode);
    }
  }

  public static String getSerialNumber() {
    return d().getSerialNumber();
  }

  public static void setSerialNumber(String serialNumber) {
    d().setSerialNumber(serialNumber);
  }

  public static void resetData() {
    d().reset();
  }
}
