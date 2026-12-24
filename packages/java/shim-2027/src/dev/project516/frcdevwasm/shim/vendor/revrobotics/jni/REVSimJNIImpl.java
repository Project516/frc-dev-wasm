package dev.project516.frcdevwasm.shim.vendor.revrobotics.jni;

import dev.project516.frcdevwasm.shim.vendor.revrobotics.sim.RevSim;
import dev.project516.frcdevwasm.shim.vendor.revrobotics.sim.Spark;
import java.util.function.DoubleSupplier;
import org.wpilib.driverstation.DriverStationErrors;

/** The simulation API that all SPARKs share: battery, plants and sensor links. */
public final class REVSimJNIImpl {
  private static volatile int fidelity;
  private static volatile boolean noiseOnByDefault;
  private static volatile long noiseSeed;

  private REVSimJNIImpl() {}

  public static void setBatteryNominal(double volts) {
    synchronized (RevSim.LOCK) {
      RevSim.sync();
      RevSim.setNominalVolts(volts);
    }
  }

  public static void setBatteryResistance(double ohms) {
    synchronized (RevSim.LOCK) {
      RevSim.sync();
      RevSim.setOhms(ohms);
    }
  }

  public static double getBatteryNominal() {
    synchronized (RevSim.LOCK) {
      RevSim.sync();
      return RevSim.nominalVolts();
    }
  }

  public static double getBatteryResistance() {
    synchronized (RevSim.LOCK) {
      RevSim.sync();
      return RevSim.ohms();
    }
  }

  public static double getBatteryLoaded() {
    synchronized (RevSim.LOCK) {
      RevSim.sync();
      return RevSim.loadedVolts();
    }
  }

  public static double getBatteryTotalCurrent() {
    synchronized (RevSim.LOCK) {
      RevSim.sync();
      return RevSim.totalAmps();
    }
  }

  public static boolean getAutoWriteRobotControllerVoltage() {
    synchronized (RevSim.LOCK) {
      RevSim.sync();
      return RevSim.writesInputVoltage();
    }
  }

  public static int getDeviceCount() {
    synchronized (RevSim.LOCK) {
      RevSim.sync();
      return RevSim.deviceCount();
    }
  }

  public static int addBatteryLoad(DoubleSupplier amps) {
    synchronized (RevSim.LOCK) {
      RevSim.sync();
      return RevSim.addLoad(amps);
    }
  }

  public static void removeBatteryLoad(int id) {
    synchronized (RevSim.LOCK) {
      RevSim.sync();
      RevSim.removeLoad(id);
    }
  }

  public static void setAutoWriteRobotControllerVoltage(boolean enabled) {
    synchronized (RevSim.LOCK) {
      RevSim.sync();
      RevSim.setWritesInputVoltage(enabled);
    }
  }

  public static boolean isSimulation() {
    return true;
  }

  public static double getAppliedVoltage(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      return spark == null ? 0 : spark.appliedVolts();
    }
  }

  public static void getSparkState(long handle, double[] out) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark == null) {
        return;
      }
      double[] values = {
        spark.appliedOutput(),
        spark.busVolts(),
        spark.motorAmps(),
        spark.temperature(),
        spark.position(Spark.PRIMARY),
        spark.velocity(Spark.PRIMARY),
        spark.setpoint(),
        spark.slot(),
        spark.atSetpoint() ? 1 : 0,
        spark.integral(),
        spark.profilePosition(),
        spark.profileVelocity(),
        0,
        0,
        spark.forwardPressed() ? 1 : 0,
        spark.reversePressed() ? 1 : 0,
        spark.softForward() ? 1 : 0,
        spark.softReverse() ? 1 : 0,
        spark.isFollower() ? 1 : 0,
      };
      System.arraycopy(values, 0, out, 0, values.length);
    }
  }

  public static void setPlant(
      long handle,
      int kind,
      double mass,
      double inertia,
      double gearRatio,
      double radius,
      double length,
      boolean limitsEnabled,
      double minTravel,
      double maxTravel) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.setPlant(kind, mass, inertia, gearRatio, radius, length, limitsEnabled, minTravel, maxTravel);
      }
    }
  }

  public static void getPlant(long handle, double[] out) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.readPlant(out);
      }
    }
  }

  public static void setPlantLoad(long handle, double load, boolean isForce) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null && !spark.setLoad(load, isForce)) {
        DriverStationErrors.reportWarning(
            "[REVLib] setLoad ignored: an elevator takes a force, and any other plant a torque", false);
      }
    }
  }

  public static void setSensorLinks(long handle, double[] packed) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.setLinks(packed);
      }
    }
  }

  public static double[] getSensorLinks(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      return spark == null ? new double[0] : spark.links();
    }
  }

  // Kept so that they read back. The bus is always instant and the sensors exact.

  public static void setBusFidelity(int value) {
    fidelity = value;
  }

  public static int getBusFidelity() {
    return fidelity;
  }

  public static void setNoiseOnByDefault(boolean on) {
    noiseOnByDefault = on;
  }

  public static boolean getNoiseOnByDefault() {
    return noiseOnByDefault;
  }

  public static void setNoiseSeed(long seed) {
    noiseSeed = seed;
  }

  public static long getNoiseSeed() {
    return noiseSeed;
  }

  public static void reset() {
    synchronized (RevSim.LOCK) {
      RevSim.sync();
      RevSim.reset();
      fidelity = 0;
      noiseOnByDefault = false;
      noiseSeed = 0;
    }
  }
}
