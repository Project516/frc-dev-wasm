package dev.project516.frcdevwasm.shim.vendor.revrobotics.jni;

import dev.project516.frcdevwasm.shim.vendor.revrobotics.sim.Params;

/** Flattened parameters, which the configure calls apply. */
public final class CANCommonJNIImpl {
  private CANCommonJNIImpl() {}

  public static String c_REVLib_FlattenParameterInt32(int paramId, int value) {
    return Params.flatten(paramId, value);
  }

  public static String c_REVLib_FlattenParameterUint32(int paramId, int value) {
    return Params.flatten(paramId, value);
  }

  public static String c_REVLib_FlattenParameterFloat(int paramId, float value) {
    return Params.flatten(paramId, Float.floatToRawIntBits(value));
  }

  public static String c_REVLib_FlattenParameterBool(int paramId, boolean value) {
    return Params.flatten(paramId, value ? 1 : 0);
  }
}
