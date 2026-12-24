package dev.project516.frcdevwasm.shim.vendor.littletonrobotics.conduit;

import dev.project516.frcdevwasm.sim.DriverStationData;
import java.lang.reflect.Field;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import org.littletonrobotics.conduit.schema.CoreInputs;
import org.littletonrobotics.conduit.schema.DSData;
import org.littletonrobotics.conduit.schema.Joystick;
import org.littletonrobotics.conduit.schema.JoystickTouchpad;
import org.littletonrobotics.conduit.schema.JoystickTouchpadFinger;
import org.littletonrobotics.conduit.schema.PDPData;
import org.littletonrobotics.conduit.schema.SystemData;
import org.wpilib.hardware.hal.DriverStationJNI;
import org.wpilib.hardware.hal.HAL;
import org.wpilib.hardware.hal.HALUtil;
import org.wpilib.hardware.hal.MatchInfoData;
import org.wpilib.hardware.hal.PowerDistributionJNI;
import org.wpilib.hardware.hal.PowerJNI;
import org.wpilib.hardware.power.PowerDistribution;

/**
 * Port of AdvantageKit's conduit natives, as built for simulation: a CoreInputs struct in a shared
 * buffer, filled from the HAL on each capture. Fields that a simulated robot has no source for stay
 * zero.
 */
public final class ConduitJniImpl {
  private static final int BUF_SIZE = 100000;
  private static final int JOYSTICKS = DriverStationJNI.MAX_JOYSTICKS;
  private static final int AXES = DriverStationJNI.MAX_JOYSTICK_AXES;
  private static final int POVS = DriverStationJNI.MAX_JOYSTICK_POVS;
  private static final int TOUCHPADS = DriverStationJNI.MAX_JOYSTICK_TOUCHPADS;
  private static final int FINGERS = DriverStationJNI.MAX_JOYSTICK_TOUCHPAD_FINGERS;
  private static final int CHANNELS = 24;
  private static final int JOYSTICK_NAME_BYTES = 256;
  private static final int TEXT_BYTES = 65;
  private static final int SERIAL_NUMBER_BYTES = 32;

  private static ByteBuffer buffer;
  private static CoreInputs inputs;
  private static int pdHandle;
  private static final AlertReader ALERTS = new AlertReader();

  // capture is synchronized, so its scratch state is shared.
  private static final float[] AXES_TMP = new float[AXES];
  private static final short[] RAW_AXES_TMP = new short[AXES];
  private static final byte[] POVS_TMP = new byte[POVS];
  private static final float[] FINGER_XY_TMP = new float[TOUCHPADS * FINGERS * 2];
  private static final long[] METADATA_TMP = new long[5 + TOUCHPADS];
  private static final Joystick STICK = new Joystick();
  private static final JoystickTouchpad TOUCHPAD = new JoystickTouchpad();
  private static final JoystickTouchpadFinger FINGER = new JoystickTouchpadFinger();
  private static final MatchInfoData MATCH = new MatchInfoData();
  private static final String[] lastNames = new String[JOYSTICKS];
  private static int lastDsVersion = -1;
  private static String lastGameData = "";
  private static String lastEventName = "";

  private ConduitJniImpl() {}

  public static synchronized ByteBuffer getBuffer() {
    if (buffer == null) {
      buffer = ByteBuffer.allocateDirect(BUF_SIZE).order(ByteOrder.LITTLE_ENDIAN);
      inputs = new CoreInputs();
      inputs.__init(0, buffer);
    }
    return buffer;
  }

  public static synchronized ByteBuffer getAlertBuffer() {
    return ALERTS.buffer();
  }

  public static void start() {}

  public static synchronized void capture() {
    getBuffer();
    inputs.mutateTimestamp(HALUtil.getMonotonicTime() / 1000);
    readDs(inputs.ds());
    readPdp(inputs.pdp());
    readSystem(inputs.sys());
    ALERTS.read(inputs);
  }

  public static synchronized void configurePowerDistribution(PowerDistribution powerDistribution) {
    getBuffer();
    PDPData pdp = inputs.pdp();
    pdHandle = handle(powerDistribution);
    pdp.mutateHandle(pdHandle);
    if (pdHandle == 0) {
      return;
    }
    try {
      pdp.mutateModuleId(PowerDistributionJNI.getModuleNumber(pdHandle));
      pdp.mutateType(PowerDistributionJNI.getType(pdHandle));
    } catch (RuntimeException e) {
      // The native reader ignores HAL errors in simulation.
    }
    pdp.mutateChannelCount(CHANNELS);
  }

  // The native reader takes the private handle too
  private static int handle(PowerDistribution powerDistribution) {
    if (powerDistribution == null) {
      return 0;
    }
    try {
      Field field = PowerDistribution.class.getDeclaredField("m_handle");
      field.setAccessible(true);
      return field.getInt(powerDistribution);
    } catch (ReflectiveOperationException e) {
      return 0;
    }
  }

  private static void readDs(DSData ds) {
    int version = DriverStationData.get().dataVersion();
    if (version != lastDsVersion) {
      lastDsVersion = version;
      readJoysticks(ds);
    }
    DriverStationJNI.getMatchInfo(MATCH);
    ds.mutateControlWord(DriverStationJNI.nativeGetControlWord());
    ds.mutateAllianceStation(DriverStationJNI.getAllianceStation().ordinal());
    ds.mutateMatchNumber(MATCH.matchNumber);
    ds.mutateReplayNumber(MATCH.replayNumber);
    ds.mutateMatchType(MATCH.matchType);
    ds.mutateMatchTime(DriverStationJNI.getMatchTime());
    String gameData = DriverStationJNI.getGameData(lastGameData);
    if (!gameData.equals(lastGameData)) {
      lastGameData = gameData;
      putBytes(gameData, TEXT_BYTES - 1, ds::mutateGameData);
    }
    if (!MATCH.eventName.equals(lastEventName)) {
      lastEventName = MATCH.eventName;
      putBytes(lastEventName, TEXT_BYTES - 1, ds::mutateEventName);
    }
  }

  private static void readJoysticks(DSData ds) {
    for (int i = 0; i < JOYSTICKS; i++) {
      byte port = (byte) i;
      ds.joysticks(STICK, i);
      String name = DriverStationJNI.getJoystickName(port);
      if (!name.equals(lastNames[i])) {
        lastNames[i] = name;
        putBytes(name, JOYSTICK_NAME_BYTES, STICK::mutateName);
      }
      STICK.mutateType(DriverStationJNI.getJoystickGamepadType(port));
      STICK.mutateSupportedOutputs(DriverStationJNI.getJoystickSupportedOutputs(port));
      STICK.mutateIsGamepad(DriverStationJNI.getJoystickIsGamepad(port) != 0);
      DriverStationJNI.getAllJoystickData(i, AXES_TMP, RAW_AXES_TMP, POVS_TMP, FINGER_XY_TMP, METADATA_TMP);
      for (int a = 0; a < AXES; a++) {
        STICK.mutateAxisValues(a, AXES_TMP[a]);
        STICK.mutateAxisRaw(a, RAW_AXES_TMP[a]);
      }
      for (int p = 0; p < POVS; p++) {
        STICK.mutatePovValues(p, POVS_TMP[p]);
      }
      STICK.mutateAxesAvailable((int) METADATA_TMP[0]);
      STICK.mutatePovsAvailable((int) METADATA_TMP[1]);
      STICK.mutateButtonsAvailable(METADATA_TMP[2]);
      STICK.mutateButtons(METADATA_TMP[3]);
      STICK.mutateTouchpadCount((int) METADATA_TMP[4]);
      for (int t = 0; t < TOUCHPADS; t++) {
        STICK.touchpads(TOUCHPAD, t);
        long state = METADATA_TMP[5 + t];
        TOUCHPAD.mutateFingerCount((int) (state >> 2) & 0xFF);
        for (int f = 0; f < FINGERS; f++) {
          TOUCHPAD.fingers(FINGER, f);
          FINGER.mutateDown((int) (state >> f) & 1);
          FINGER.mutateX(FINGER_XY_TMP[(t * FINGERS + f) * 2]);
          FINGER.mutateY(FINGER_XY_TMP[(t * FINGERS + f) * 2 + 1]);
        }
      }
    }
  }

  private static void readPdp(PDPData pdp) {
    if (pdHandle == 0) {
      return;
    }
    try {
      double[] currents = PowerDistributionJNI.getAllCurrents(pdHandle);
      for (int i = 0; i < CHANNELS; i++) {
        pdp.mutateChannelCurrent(i, i < currents.length ? currents[i] : 0);
      }
      pdp.mutateTemperature(PowerDistributionJNI.getTemperature(pdHandle));
      pdp.mutateVoltage(PowerDistributionJNI.getVoltage(pdHandle));
      pdp.mutateTotalCurrent(PowerDistributionJNI.getTotalCurrent(pdHandle));
      pdp.mutateTotalPower(PowerDistributionJNI.getTotalPower(pdHandle));
      pdp.mutateTotalEnergy(PowerDistributionJNI.getTotalEnergy(pdHandle));
      pdp.mutateFaults(PowerDistributionJNI.getFaultsNative(pdHandle) & 0xFFFFFFFFL);
      pdp.mutateStickyFaults(PowerDistributionJNI.getStickyFaultsNative(pdHandle) & 0xFFFFFFFFL);
    } catch (RuntimeException e) {
      // As configurePowerDistribution.
    }
  }

  private static void readSystem(SystemData sys) {
    sys.mutateBatteryVoltage(PowerJNI.getVinVoltage());
    sys.mutateSystemActive(HAL.getSystemActive());
    sys.mutateTeamNumber(Integer.toUnsignedLong(HALUtil.getTeamNumber()));
    sys.mutateEpochTime(System.currentTimeMillis() * 1000);
    sys.mutateEpochTimeValid(HAL.getSystemTimeValid());
    putBytes(HALUtil.getSerialNumber(), SERIAL_NUMBER_BYTES - 1, sys::mutateSerialNumber);
    sys.mutateRuntimeType(HALUtil.getHALRuntimeType());
    sys.mutateCommsDisableCount(HAL.getCommsDisableCount());
    sys.mutateFaultBrownout(HAL.getBrownedOut());
    sys.mutateFaultCountBrownout(HAL.getBrownoutCount());
    // WPILib 2027 has no RSL state to read
    sys.mutateFaultRsl(false);
    sys.mutateCpuPercent(HAL.getCPUUtilization());
    sys.mutateCpuTemp(PowerJNI.getCPUTemp());
    sys.mutateCurrent3v3(PowerJNI.getUserCurrent3V3());
  }

  private interface ByteSetter {
    void set(int index, int value);
  }

  /** Writes a string zero-padded to {@code size} bytes. */
  private static void putBytes(String s, int size, ByteSetter setter) {
    byte[] bytes = s == null ? new byte[0] : s.getBytes(StandardCharsets.UTF_8);
    for (int i = 0; i < size; i++) {
      setter.set(i, i < bytes.length ? bytes[i] : 0);
    }
  }
}
