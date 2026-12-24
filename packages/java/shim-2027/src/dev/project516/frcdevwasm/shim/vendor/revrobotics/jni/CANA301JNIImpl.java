package dev.project516.frcdevwasm.shim.vendor.revrobotics.jni;

import com.revrobotics.spark.A301.PeriodicStatus0;
import com.revrobotics.spark.A301.PeriodicStatus1;
import com.revrobotics.spark.A301.PeriodicStatus2;
import com.revrobotics.spark.A301.PeriodicStatus3;
import dev.project516.frcdevwasm.shim.vendor.revrobotics.sim.RevSim;

/** A301 motors, which read as idle. The frames exist because REVLib cannot take a missing one. */
public final class CANA301JNIImpl {
  private CANA301JNIImpl() {}

  public static PeriodicStatus0 c_A301_GetPeriodicStatus0(long handle) {
    return new PeriodicStatus0(0, 12, 0, 25, true, 0, RevSim.OK, RevSim.timestamp());
  }

  public static PeriodicStatus1 c_A301_GetPeriodicStatus1(long handle) {
    return new PeriodicStatus1(
        false, false, false, false, false, false, false, false,
        false, false, false, false, false, false, false, false,
        false, false, false, false, false, false, false, false,
        false, false, false, false, false, false, false, false,
        false,
        RevSim.OK,
        RevSim.timestamp());
  }

  public static PeriodicStatus2 c_A301_GetPeriodicStatus2(long handle) {
    return new PeriodicStatus2(0, 0, RevSim.OK, RevSim.timestamp());
  }

  public static PeriodicStatus3 c_A301_GetPeriodicStatus3(long handle) {
    return new PeriodicStatus3(0, RevSim.OK, RevSim.timestamp());
  }
}
