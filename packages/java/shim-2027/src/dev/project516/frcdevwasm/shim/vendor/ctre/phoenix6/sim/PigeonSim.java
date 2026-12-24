package dev.project516.frcdevwasm.shim.vendor.ctre.phoenix6.sim;

/** A Pigeon 2 or 3. The sim state writes the raw yaw, which integrates so that a later setYaw survives. */
public final class PigeonSim extends Device {
  private double rawYaw;
  private double lastRaw;
  private double yawOffset;
  private double pitch;
  private double roll;
  private double rateX;
  private double rateY;
  private double rateZ;
  private double supplyVoltage = 12;

  PigeonSim(String model, int id) {
    super(model, id);
  }

  @Override
  public void setInput(String name, double value) {
    synchronized (PhoenixSim.LOCK) {
      switch (name) {
        case "RawYaw" -> {
          rawYaw += value - lastRaw;
          lastRaw = value;
        }
        case "AddYaw" -> {
          rawYaw += value;
          lastRaw += value;
        }
        case "Pitch" -> pitch = value;
        case "Roll" -> roll = value;
        case "AngularVelocityX" -> rateX = value;
        case "AngularVelocityY" -> rateY = value;
        case "AngularVelocityZ" -> rateZ = value;
        case "SupplyVoltage" -> supplyVoltage = value;
        default -> super.setInput(name, value);
      }
    }
  }

  /** The yaw in degrees. */
  public double yaw() {
    synchronized (PhoenixSim.LOCK) {
      return rawYaw + yawOffset;
    }
  }

  @Override
  public double signal(String spn) {
    synchronized (PhoenixSim.LOCK) {
      return switch (spn) {
        case "PigeonYaw" -> yaw();
        case "PigeonPitch" -> pitch;
        case "PigeonRoll" -> roll;
        case "PigeonAngularVelocityX", "PigeonAngularVelocityXProj", "PigeonAngularVelocityXWorld" -> rateX;
        case "PigeonAngularVelocityY", "PigeonAngularVelocityYProj", "PigeonAngularVelocityYWorld" -> rateY;
        case "PigeonAngularVelocityZ", "PigeonAngularVelocityZProj", "PigeonAngularVelocityZWorld" -> rateZ;
        case "Pigeon_SupplyVoltage" -> supplyVoltage;
        case "PigeonTemperature" -> 30;
        case "PigeonQuatW", "PigeonQuatX", "PigeonQuatY", "PigeonQuatZ" -> quaternion(spn);
        case "PigeonGravityVectorX" -> -Math.sin(Math.toRadians(pitch));
        case "PigeonGravityVectorY" ->
            Math.sin(Math.toRadians(roll)) * Math.cos(Math.toRadians(pitch));
        case "PigeonGravityVectorZ" ->
            Math.cos(Math.toRadians(roll)) * Math.cos(Math.toRadians(pitch));
        default -> Double.NaN;
      };
    }
  }

  private double quaternion(String spn) {
    double cy = Math.cos(Math.toRadians(yaw()) / 2);
    double sy = Math.sin(Math.toRadians(yaw()) / 2);
    double cp = Math.cos(Math.toRadians(pitch) / 2);
    double sp = Math.sin(Math.toRadians(pitch) / 2);
    double cr = Math.cos(Math.toRadians(roll) / 2);
    double sr = Math.sin(Math.toRadians(roll) / 2);
    return switch (spn) {
      case "PigeonQuatW" -> cr * cp * cy + sr * sp * sy;
      case "PigeonQuatX" -> sr * cp * cy - cr * sp * sy;
      case "PigeonQuatY" -> cr * sp * cy + sr * cp * sy;
      default -> cr * cp * sy - sr * sp * cy;
    };
  }

  @Override
  protected void action(String spn, double value) {
    if (spn.equals("Pigeon_SetYaw")) {
      yawOffset = value - rawYaw;
    }
  }
}
