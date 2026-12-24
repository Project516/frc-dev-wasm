package dev.project516.frcdevwasm.shim.vendor.revrobotics.sim;

import com.revrobotics.spark.config.SparkParameters;
import java.util.Arrays;

/**
 * The parameters of one REV device, as raw 32-bit values by parameter id. Configs flatten to one
 * {@code id,hex} line per parameter.
 */
public final class Params {
  public static final int INT32 = 1;
  public static final int UINT32 = 2;
  public static final int FLOAT = 3;
  public static final int BOOL = 4;

  private static final int SIZE = 256;
  private static final int SLOTS = 4;
  private static final int[] SPARK_TYPES = new int[SIZE];
  private static final int[] SPARK_DEFAULTS = new int[SIZE];

  static {
    for (SparkParameters p : SparkParameters.values()) {
      SPARK_TYPES[p.value] =
          switch (p.type) {
            case INT32 -> INT32;
            case UINT32 -> UINT32;
            case FLOAT -> FLOAT;
            case BOOL -> BOOL;
          };
    }
    // What the simulated firmware of REVLib 2027.0.0-beta-1 reports
    ints(SparkParameters.kInputMode, 1, SparkParameters.kClosedLoopControlSensor, 1, SparkParameters.kPolePairs, 7);
    ints(SparkParameters.kHardLimitFwdEn, 1, SparkParameters.kHardLimitRevEn, 1, SparkParameters.kLimitSwitchPositionSensor, 1);
    ints(SparkParameters.kSmartCurrentStallLimit, 80, SparkParameters.kSmartCurrentFreeLimit, 20, SparkParameters.kSmartCurrentConfig, 10000);
    ints(SparkParameters.kMotorKv, 480, SparkParameters.kEncoderCountsPerRev, 8192, SparkParameters.kEncoderAverageDepth, 8);
    ints(SparkParameters.kEncoderSampleDelta, 20, SparkParameters.kAnalogAverageDepth, 64, SparkParameters.kAnalogSampleDelta, 200);
    ints(SparkParameters.kAltEncoderCountsPerRev, 8192, SparkParameters.kAltEncoderAverageDepth, 8, SparkParameters.kAltEncoderSampleDelta, 20);
    ints(SparkParameters.kDutyCycleAverageDepth, 7, SparkParameters.kDutyCycleSensorPrescaler, 17);
    ints(SparkParameters.kStatus0Period, 10, SparkParameters.kStatus1Period, 250, SparkParameters.kStatus2Period, 20);
    ints(SparkParameters.kStatus3Period, 20, SparkParameters.kStatus4Period, 20, SparkParameters.kStatus5Period, 20);
    ints(SparkParameters.kStatus6Period, 20, SparkParameters.kStatus7Period, 20, SparkParameters.kStatus8Period, 20, SparkParameters.kStatus9Period, 100);
    floats(SparkParameters.kInputDeadband, 0, 0.05f);
    floats(SparkParameters.kCurrentChop, 0, 115);
    floats(SparkParameters.kDutyCycleRangeOffset, 0, 0.5f);
    floats(SparkParameters.kPositionPIDMaxInput, 0, 1);
    for (int slot = 0; slot < SLOTS; slot++) {
      floats(SparkParameters.kOutputMin_0, slot * 8, -1);
      floats(SparkParameters.kOutputMax_0, slot * 8, 1);
      floats(SparkParameters.kCosRatio_0, slot * 5, 1);
    }
  }

  private static void ints(Object... idsAndValues) {
    for (int i = 0; i < idsAndValues.length; i += 2) {
      SPARK_DEFAULTS[((SparkParameters) idsAndValues[i]).value] = (Integer) idsAndValues[i + 1];
    }
  }

  private static void floats(SparkParameters p, int offset, float value) {
    SPARK_DEFAULTS[p.value + offset] = Float.floatToRawIntBits(value);
  }

  public static Params spark() {
    return new Params(SPARK_DEFAULTS);
  }

  private final int[] defaults;
  private final int[] bits;

  public Params(int[] defaults) {
    this.defaults = Arrays.copyOf(defaults, SIZE);
    this.bits = this.defaults.clone();
  }

  private static boolean known(int id) {
    return id >= 0 && id < SIZE;
  }

  public static int sparkType(int id) {
    return known(id) ? SPARK_TYPES[id] : 0;
  }

  public void reset() {
    System.arraycopy(defaults, 0, bits, 0, SIZE);
  }

  public void setInt(int id, int value) {
    if (known(id)) {
      bits[id] = value;
    }
  }

  public void setFloat(int id, float value) {
    setInt(id, Float.floatToRawIntBits(value));
  }

  public void setBool(int id, boolean value) {
    setInt(id, value ? 1 : 0);
  }

  public int getInt(int id) {
    return known(id) ? bits[id] : 0;
  }

  public float getFloat(int id) {
    return Float.intBitsToFloat(getInt(id));
  }

  public boolean getBool(int id) {
    return getInt(id) != 0;
  }

  int getInt(SparkParameters p) {
    return bits[p.value];
  }

  float getFloat(SparkParameters p) {
    return Float.intBitsToFloat(bits[p.value]);
  }

  /** A parameter of a closed loop slot, whose ids repeat every {@code stride}. */
  float getFloat(SparkParameters p, int slot, int stride) {
    return Float.intBitsToFloat(bits[p.value + slot * stride]);
  }

  boolean getBool(SparkParameters p) {
    return bits[p.value] != 0;
  }

  public static String flatten(int id, int bits) {
    return id + "," + Integer.toHexString(bits).toUpperCase(java.util.Locale.ROOT) + "\n";
  }

  public void apply(String flattened) {
    for (String line : flattened.split("\n")) {
      int comma = line.indexOf(',');
      if (comma > 0) {
        setInt(Integer.parseInt(line.substring(0, comma)), Integer.parseUnsignedInt(line.substring(comma + 1), 16));
      }
    }
  }
}
