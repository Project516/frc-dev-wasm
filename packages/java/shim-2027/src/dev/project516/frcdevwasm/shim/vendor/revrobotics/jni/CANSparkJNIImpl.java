package dev.project516.frcdevwasm.shim.vendor.revrobotics.jni;

import com.revrobotics.MutableInt;
import com.revrobotics.jni.CANSparkJNI;
import com.revrobotics.spark.SparkLowLevel.PeriodicStatus0;
import com.revrobotics.spark.SparkLowLevel.PeriodicStatus1;
import com.revrobotics.spark.SparkLowLevel.PeriodicStatus2;
import com.revrobotics.spark.SparkLowLevel.PeriodicStatus3;
import com.revrobotics.spark.SparkLowLevel.PeriodicStatus4;
import com.revrobotics.spark.SparkLowLevel.PeriodicStatus5;
import com.revrobotics.spark.SparkLowLevel.PeriodicStatus6;
import com.revrobotics.spark.SparkLowLevel.PeriodicStatus7;
import com.revrobotics.spark.SparkLowLevel.PeriodicStatus8;
import com.revrobotics.spark.SparkLowLevel.PeriodicStatus9;
import com.revrobotics.spark.config.SparkParameters;
import dev.project516.frcdevwasm.shim.vendor.revrobotics.sim.Params;
import dev.project516.frcdevwasm.shim.vendor.revrobotics.sim.RevSim;
import dev.project516.frcdevwasm.shim.vendor.revrobotics.sim.Spark;

/**
 * SPARK controllers, whose firmware is {@link Spark}. The status frames are always on and read the
 * present state.
 */
public final class CANSparkJNIImpl {
  private static final int API_MAJOR = 2027;
  // 27.0.1, as REVLib's simulated firmware
  private static final int FIRMWARE_VERSION = 27 << 24 | 1;
  private static final double DUTY_CYCLE_PERIOD_US = 1024;

  private CANSparkJNIImpl() {}

  public static int c_Spark_RegisterId(int busId, int deviceId) {
    synchronized (RevSim.LOCK) {
      return RevSim.handleOf(busId, deviceId) == 0 ? RevSim.OK : RevSim.DUPLICATE_CAN_ID;
    }
  }

  public static long c_Spark_Create(int busId, int deviceId, int motorType, int sparkModel, MutableInt status) {
    synchronized (RevSim.LOCK) {
      status.value = RevSim.OK;
      return RevSim.create(busId, deviceId, motorType, sparkModel);
    }
  }

  public static void c_Spark_Close(long handle) {
    synchronized (RevSim.LOCK) {
      RevSim.close(handle);
    }
  }

  public static void c_Spark_Destroy(long handle) {
    synchronized (RevSim.LOCK) {
      RevSim.close(handle);
    }
  }

  public static int c_Spark_GetFirmwareVersion(long handle) {
    return FIRMWARE_VERSION;
  }

  public static int c_Spark_GetAPIMajorRevision() {
    return API_MAJOR;
  }

  public static int c_Spark_GetAPIVersion() {
    return API_MAJOR << 16;
  }

  public static int c_Spark_GetSparkModel(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      return spark == null ? 0 : spark.model();
    }
  }

  // parameters

  public static int c_Spark_GetParameterType(int paramId) {
    return Params.sparkType(paramId);
  }

  public static int c_Spark_SetParameterFloat32(long handle, int paramId, float value) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.params.setFloat(paramId, value);
      }
      return RevSim.OK;
    }
  }

  public static float c_Spark_GetParameterFloat32(long handle, int paramId) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      return spark == null ? 0 : spark.params.getFloat(paramId);
    }
  }

  public static int c_Spark_SetParameterInt32(long handle, int paramId, int value) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.params.setInt(paramId, value);
      }
      return RevSim.OK;
    }
  }

  public static int c_Spark_GetParameterInt32(long handle, int paramId) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      return spark == null ? 0 : spark.params.getInt(paramId);
    }
  }

  public static int c_Spark_SetParameterUint32(long handle, int paramId, int value) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.params.setInt(paramId, value);
      }
      return RevSim.OK;
    }
  }

  public static int c_Spark_GetParameterUint32(long handle, int paramId) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      return spark == null ? 0 : spark.params.getInt(paramId);
    }
  }

  public static int c_Spark_SetParameterBool(long handle, int paramId, boolean value) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.params.setBool(paramId, value);
      }
      return RevSim.OK;
    }
  }

  public static boolean c_Spark_GetParameterBool(long handle, int paramId) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      return spark == null ? false : spark.params.getBool(paramId);
    }
  }

  public static int c_Spark_Configure(long handle, String flattenedString, boolean resetSafeParameters, boolean persistParameters) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark == null) {
        return RevSim.OK;
      }
      if (resetSafeParameters) {
        spark.resetParameters();
      }
      spark.params.apply(flattenedString);
      return persistParameters && spark.enabled() ? RevSim.CANNOT_PERSIST_WHILE_ENABLED : RevSim.OK;
    }
  }

  public static int c_Spark_ConfigureAsync(
      long handle, String flattenedString, boolean resetSafeParameters, boolean persistParameters) {
    return c_Spark_Configure(handle, flattenedString, resetSafeParameters, persistParameters);
  }

  public static int c_Spark_ResetSafeParameters(long handle, boolean persist) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.resetParameters();
      }
      return RevSim.OK;
    }
  }

  public static int c_Spark_SetInverted(long handle, boolean inverted) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.params.setBool(SparkParameters.kInverted.value, inverted);
      }
      return RevSim.OK;
    }
  }

  public static boolean c_Spark_GetInverted(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      return spark == null ? false : spark.inverted();
    }
  }

  // control

  public static int c_Spark_SetpointCommand(long handle, float value, int ctrlType, int pidSlot, float arbFeedforward, int arbFFUnits) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.command(value, ctrlType, pidSlot, arbFeedforward, arbFFUnits == 1);
      }
      return RevSim.OK;
    }
  }

  public static int c_Spark_SetEncoderPosition(long handle, float position) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.setEncoderPosition(Spark.PRIMARY, position);
      }
      return RevSim.OK;
    }
  }

  public static int c_Spark_SetAltEncoderPosition(long handle, float position) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.setEncoderPosition(Spark.ALTERNATE, position);
      }
      return RevSim.OK;
    }
  }

  public static int c_Spark_SetIAccum(long handle, float iAccum) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.setIntegral(iAccum);
      }
      return RevSim.OK;
    }
  }

  public static int c_Spark_StartFollowerMode(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.setFollowerPaused(false);
      }
      return RevSim.OK;
    }
  }

  public static int c_Spark_StartFollowerModeAsync(long handle) {
    return c_Spark_StartFollowerMode(handle);
  }

  public static int c_Spark_StopFollowerMode(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.setFollowerPaused(true);
      }
      return RevSim.OK;
    }
  }

  public static int c_Spark_StopFollowerModeAsync(long handle) {
    return c_Spark_StopFollowerMode(handle);
  }

  public static float c_Spark_SafeFloat(float f) {
    return Float.isFinite(f) ? f : 0;
  }

  // status frames

  public static PeriodicStatus0 c_Spark_GetPeriodicStatus0(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark == null) {
        return new PeriodicStatus0(0, 0, 0, 0, false, false, false, false, false, false, RevSim.OK, RevSim.timestamp());
      }
      return new PeriodicStatus0(
          spark.appliedOutput(),
          spark.busVolts(),
          spark.motorAmps(),
          spark.temperature(),
          spark.forwardPressed(),
          spark.reversePressed(),
          spark.softForward(),
          spark.softReverse(),
          spark.inverted(),
          true,
          RevSim.OK,
          RevSim.timestamp());
    }
  }

  public static PeriodicStatus1 c_Spark_GetPeriodicStatus1(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      boolean follower = spark != null && spark.isFollower();
      // No faults or warnings, active or sticky
      return new PeriodicStatus1(
          false, false, false, false, false, false, false, false,
          false, false, false, false, false, false, false, false,
          false, false, false, false, false, false, false, false,
          false, false, false, false, false, false, false, false,
          follower,
          RevSim.OK,
          RevSim.timestamp());
    }
  }

  public static PeriodicStatus2 c_Spark_GetPeriodicStatus2(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark == null) {
        return new PeriodicStatus2(0, 0, RevSim.OK, RevSim.timestamp());
      }
      return new PeriodicStatus2(
          spark.velocity(Spark.PRIMARY),
          spark.position(Spark.PRIMARY),
          RevSim.OK,
          RevSim.timestamp());
    }
  }

  public static PeriodicStatus3 c_Spark_GetPeriodicStatus3(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark == null) {
        return new PeriodicStatus3(0, 0, 0, RevSim.OK, RevSim.timestamp());
      }
      return new PeriodicStatus3(
          spark.rawPosition(Spark.ANALOG),
          spark.velocity(Spark.ANALOG),
          spark.position(Spark.ANALOG),
          RevSim.OK,
          RevSim.timestamp());
    }
  }

  public static PeriodicStatus4 c_Spark_GetPeriodicStatus4(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark == null) {
        return new PeriodicStatus4(0, 0, RevSim.OK, RevSim.timestamp());
      }
      return new PeriodicStatus4(
          spark.velocity(Spark.ALTERNATE),
          spark.position(Spark.ALTERNATE),
          RevSim.OK,
          RevSim.timestamp());
    }
  }

  public static PeriodicStatus5 c_Spark_GetPeriodicStatus5(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark == null) {
        return new PeriodicStatus5(0, 0, RevSim.OK, RevSim.timestamp());
      }
      return new PeriodicStatus5(
          spark.velocity(Spark.ABSOLUTE),
          spark.position(Spark.ABSOLUTE),
          RevSim.OK,
          RevSim.timestamp());
    }
  }

  public static PeriodicStatus6 c_Spark_GetPeriodicStatus6(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark == null) {
        return new PeriodicStatus6(0, 0, false, RevSim.OK, RevSim.timestamp());
      }
      return new PeriodicStatus6(
          spark.rawPosition(Spark.ABSOLUTE),
          DUTY_CYCLE_PERIOD_US,
          false,
          RevSim.OK,
          RevSim.timestamp());
    }
  }

  public static PeriodicStatus7 c_Spark_GetPeriodicStatus7(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark == null) {
        return new PeriodicStatus7(0, RevSim.OK, RevSim.timestamp());
      }
      return new PeriodicStatus7(
          spark.integral(),
          RevSim.OK,
          RevSim.timestamp());
    }
  }

  public static PeriodicStatus8 c_Spark_GetPeriodicStatus8(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark == null) {
        return new PeriodicStatus8(0, false, 0, RevSim.OK, RevSim.timestamp());
      }
      return new PeriodicStatus8(
          spark.setpoint(),
          spark.atSetpoint(),
          spark.slot(),
          RevSim.OK,
          RevSim.timestamp());
    }
  }

  public static PeriodicStatus9 c_Spark_GetPeriodicStatus9(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark == null) {
        return new PeriodicStatus9(0, 0, RevSim.OK, RevSim.timestamp());
      }
      return new PeriodicStatus9(
          spark.profilePosition(),
          spark.profileVelocity(),
          RevSim.OK,
          RevSim.timestamp());
    }
  }

  // simulation

  public static long c_SIM_Spark_GetDevice(int busId, int deviceId) {
    synchronized (RevSim.LOCK) {
      return RevSim.handleOf(busId, deviceId);
    }
  }

  public static void c_Spark_SimSetIterateState(long handle, float velocityRPM, boolean hasPosition, double positionRot) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.iterate(velocityRPM, hasPosition, positionRot);
      }
    }
  }

  public static void c_SIM_Spark_SetMotorCharacteristics(long handle, float freeSpeedRPM, float stallTorqueNm, float stallCurrentAmps) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.setMotor(freeSpeedRPM, stallTorqueNm, stallCurrentAmps);
      }
    }
  }

  public static void c_SIM_Spark_SetEnableSource(long handle, int source) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.setEnableSource(source);
      }
    }
  }

  public static void c_SIM_Spark_SetSimBusVoltage(long handle, float volts) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.overrideBusVoltage(volts);
      }
    }
  }

  public static void c_SIM_Spark_UseSimulatedBattery(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.overrideBusVoltage(Double.NaN);
      }
    }
  }

  public static void c_SIM_Spark_CreateSensorSim(long handle, int sensor) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.createSensor(sensor);
      }
    }
  }

  public static void c_SIM_Spark_SetSensorPosition(long handle, int sensor, double position) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.moveSensor(sensor, position);
      }
    }
  }

  public static void c_SIM_Spark_SetSensorVelocity(long handle, int sensor, double velocity) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.spinSensor(sensor, velocity);
      }
    }
  }

  public static void c_SIM_Spark_SetSimAnalogSensorVoltage(long handle, double volts) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.moveSensor(Spark.ANALOG, volts);
      }
    }
  }

  public static void c_Spark_CreateRelativeEncoderSim(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.createSensor(CANSparkJNI.SIM_SENSOR_PRIMARY);
      }
    }
  }

  public static void c_Spark_CreateAlternateEncoderSim(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.createSensor(CANSparkJNI.SIM_SENSOR_EXT_OR_ALT);
      }
    }
  }

  public static void c_Spark_CreateAbsoluteEncoderSim(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.createSensor(CANSparkJNI.SIM_SENSOR_ABSOLUTE);
      }
    }
  }

  public static void c_Spark_CreateAnalogSensorSim(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.createSensor(CANSparkJNI.SIM_SENSOR_ANALOG);
      }
    }
  }

  public static void c_Spark_CreateForwardLimitSwitchSim(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.createSensor(CANSparkJNI.SIM_SENSOR_FORWARD_LIMIT);
      }
    }
  }

  public static void c_Spark_CreateReverseLimitSwitchSim(long handle) {
    synchronized (RevSim.LOCK) {
      Spark spark = RevSim.spark(handle);
      if (spark != null) {
        spark.createSensor(CANSparkJNI.SIM_SENSOR_REVERSE_LIMIT);
      }
    }
  }
}
