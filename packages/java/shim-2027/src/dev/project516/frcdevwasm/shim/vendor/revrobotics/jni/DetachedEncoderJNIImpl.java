package dev.project516.frcdevwasm.shim.vendor.revrobotics.jni;

import com.revrobotics.encoder.DetachedEncoder.FirmwareVersion;
import com.revrobotics.encoder.DetachedEncoder.PeriodicStatus0;
import com.revrobotics.encoder.DetachedEncoder.PeriodicStatus1;
import com.revrobotics.encoder.DetachedEncoder.PeriodicStatus2;
import com.revrobotics.encoder.DetachedEncoder.PeriodicStatus3;
import com.revrobotics.encoder.DetachedEncoder.PeriodicStatus4;
import com.revrobotics.encoder.config.DetachedEncoderParameter;
import dev.project516.frcdevwasm.shim.vendor.revrobotics.sim.Params;
import dev.project516.frcdevwasm.shim.vendor.revrobotics.sim.RevSim;
import java.util.HashMap;
import java.util.Map;

/** CAN encoders. Configs and the position that robot code sets read back, and nothing turns them. */
public final class DetachedEncoderJNIImpl {
  private static final class Encoder {
    final int key;
    final int model;
    final Params params = new Params(new int[0]);
    double position;

    Encoder(int key, int model) {
      this.key = key;
      this.model = model;
    }
  }

  private static final Map<Long, Encoder> ENCODERS = new HashMap<>();
  // Stands in for a closed encoder
  private static final Encoder NONE = new Encoder(-1, 0);

  private DetachedEncoderJNIImpl() {}

  private static Encoder encoder(long handle) {
    synchronized (RevSim.LOCK) {
      return ENCODERS.getOrDefault(handle, NONE);
    }
  }

  private static int key(int bus, int id) {
    return bus << 8 | id;
  }

  public static int registerId(int bus, int id) {
    synchronized (RevSim.LOCK) {
      boolean taken = ENCODERS.values().stream().anyMatch(e -> e.key == key(bus, id));
      return taken ? RevSim.DUPLICATE_CAN_ID : RevSim.OK;
    }
  }

  public static long create(int bus, int id, int model) {
    synchronized (RevSim.LOCK) {
      long handle = RevSim.nextHandle();
      ENCODERS.put(handle, new Encoder(key(bus, id), model));
      return handle;
    }
  }

  public static void close(long handle) {
    synchronized (RevSim.LOCK) {
      ENCODERS.remove(handle);
    }
  }

  public static void destroy(long handle) {
    close(handle);
  }

  public static int getEncoderModel(long handle) {
    return encoder(handle).model;
  }

  public static FirmwareVersion getFirmwareVersion(long handle) {
    return new FirmwareVersion(0, 0, 0, 0, 0, 0);
  }

  public static int setEncoderPosition(long handle, double position) {
    synchronized (RevSim.LOCK) {
      encoder(handle).position = position;
      return RevSim.OK;
    }
  }

  public static int getParameterType(int index) {
    for (DetachedEncoderParameter p : DetachedEncoderParameter.values()) {
      if (p.index == index) {
        return switch (p) {
          case kEncoderInverted -> Params.BOOL;
          case kDutyCycleOffset, kDutyCycleRangeOffset, kDutyCycleStartPulseUs, kDutyCycleEndPulseUs, kDutyCyclePeriodUs -> Params.FLOAT;
          default -> Params.UINT32;
        };
      }
    }
    return 0;
  }

  public static int configure(long handle, String flattened, boolean reset) {
    synchronized (RevSim.LOCK) {
      Encoder encoder = encoder(handle);
      if (reset) {
        encoder.params.reset();
      }
      encoder.params.apply(flattened);
      return RevSim.OK;
    }
  }

  private static int intOf(long handle, DetachedEncoderParameter p) {
    return encoder(handle).params.getInt(p.index);
  }

  private static float floatOf(long handle, DetachedEncoderParameter p) {
    return encoder(handle).params.getFloat(p.index);
  }

  public static boolean isInverted(long handle) {
    return encoder(handle).params.getBool(DetachedEncoderParameter.kEncoderInverted.index);
  }

  public static int getAverageDepth(long handle) {
    return intOf(handle, DetachedEncoderParameter.kEncoderAverageDepth);
  }

  public static float getDutyCycleRangeOffset(long handle) {
    return floatOf(handle, DetachedEncoderParameter.kDutyCycleRangeOffset);
  }

  public static int getDutyCycleAverageDepth(long handle) {
    return intOf(handle, DetachedEncoderParameter.kDutyCycleAverageDepth);
  }

  public static float getDutyCycleOffset(long handle) {
    return floatOf(handle, DetachedEncoderParameter.kDutyCycleOffset);
  }

  public static float getDutyCycleStartPulseUs(long handle) {
    return floatOf(handle, DetachedEncoderParameter.kDutyCycleStartPulseUs);
  }

  public static float getDutyCycleEndPulseUs(long handle) {
    return floatOf(handle, DetachedEncoderParameter.kDutyCycleEndPulseUs);
  }

  public static float getDutyCyclePeriodUs(long handle) {
    return floatOf(handle, DetachedEncoderParameter.kDutyCyclePeriodUs);
  }

  public static int getCountsPerRevolution(long handle) {
    return intOf(handle, DetachedEncoderParameter.kEncoderCountsPerRev);
  }

  public static int getEncoderAnglePeriodMs(long handle) {
    return intOf(handle, DetachedEncoderParameter.kStatus2Period);
  }

  public static int getEncoderPositionPeriodMs(long handle) {
    return intOf(handle, DetachedEncoderParameter.kStatus3Period);
  }

  public static int getEncoderVelocityPeriodMs(long handle) {
    return intOf(handle, DetachedEncoderParameter.kStatus4Period);
  }

  public static PeriodicStatus0 getStatus0(long handle) {
    return new PeriodicStatus0(encoder(handle).model, RevSim.OK, RevSim.timestamp());
  }

  public static PeriodicStatus1 getStatus1(long handle) {
    return new PeriodicStatus1(
        false, false, false, false, false, false, false, false, false, false, RevSim.OK, RevSim.timestamp());
  }

  public static PeriodicStatus2 getStatus2(long handle) {
    return new PeriodicStatus2(0, 0, RevSim.OK, RevSim.timestamp());
  }

  public static PeriodicStatus3 getStatus3(long handle) {
    synchronized (RevSim.LOCK) {
      return new PeriodicStatus3((float) encoder(handle).position, RevSim.OK, RevSim.timestamp());
    }
  }

  public static PeriodicStatus4 getStatus4(long handle) {
    return new PeriodicStatus4(0, RevSim.OK, RevSim.timestamp());
  }
}
