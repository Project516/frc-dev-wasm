package dev.project516.frcdevwasm.shim.vendor.revrobotics.jni;

/** Error texts. */
public final class REVLibJNIImpl {
  private REVLibJNIImpl() {}

  public static String c_REVLib_ErrorFromCode(int errorCode) {
    return switch (errorCode) {
      case 0 -> "No Error";
      case 2 -> "timed out while waiting for";
      case 3 -> "Function or feature not implemented";
      case 18 -> "A CANREVLib object with this ID was already created.";
      case 19 -> "A CANREVLib object was given an invalid CAN ID.";
      case 26 -> "Cannot persist parameters while the device is enabled.";
      default -> "REVLib error " + errorCode;
    };
  }
}
