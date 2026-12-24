package dev.project516.frcdevwasm.shim.vendor.revrobotics.jni;

import com.revrobotics.servohub.ServoHubLowLevel.PeriodicStatus0;
import com.revrobotics.servohub.ServoHubLowLevel.PeriodicStatus1;
import com.revrobotics.servohub.ServoHubLowLevel.PeriodicStatus2;
import com.revrobotics.servohub.ServoHubLowLevel.PeriodicStatus3;
import com.revrobotics.servohub.ServoHubLowLevel.PeriodicStatus4;
import com.revrobotics.servohub.config.ServoChannelConfig.PulseRange;
import com.revrobotics.servohub.config.ServoHubParameter;
import dev.project516.frcdevwasm.shim.vendor.revrobotics.sim.Params;
import dev.project516.frcdevwasm.shim.vendor.revrobotics.sim.RevSim;
import dev.project516.frcdevwasm.sim.DriverStationData;
import java.util.HashMap;
import java.util.Map;
import org.wpilib.hardware.hal.SimBoolean;
import org.wpilib.hardware.hal.SimDevice;
import org.wpilib.hardware.hal.SimDevice.Direction;
import org.wpilib.hardware.hal.SimDouble;
import org.wpilib.hardware.hal.SimInt;

/** Servo Hubs. Channel commands and configs read back and show in the Sim GUI. */
public final class CANServoHubJNIImpl {
  private static final int CHANNELS = 6;
  private static final int PULSE_PARAMETERS = 3;
  private static final int CAN_MODE = 1;
  private static final int[] DEFAULTS = new int[ServoHubParameter.values().length];

  static {
    for (int channel = 0; channel < CHANNELS; channel++) {
      DEFAULTS[channel * PULSE_PARAMETERS] = 500;
      DEFAULTS[channel * PULSE_PARAMETERS + 1] = 1500;
      DEFAULTS[channel * PULSE_PARAMETERS + 2] = 2500;
    }
  }

  private static final class Hub {
    final int key;
    final Params params = new Params(DEFAULTS);
    final int[] pulseWidths = new int[CHANNELS];
    final boolean[] enabled = new boolean[CHANNELS];
    final SimDevice device;
    SimDouble voltage;
    SimDouble servoVoltage;
    SimDouble current;
    final SimInt[] pulseValues = new SimInt[CHANNELS];
    final SimBoolean[] enabledValues = new SimBoolean[CHANNELS];
    final SimBoolean[] poweredValues = new SimBoolean[CHANNELS];
    final SimInt[] bankPeriods = new SimInt[2];

    Hub(int bus, int id) {
      key = key(bus, id);
      device = SimDevice.create("Servo Hub [" + bus + "," + id + "]");
      if (device == null) {
        return;
      }
      voltage = device.createDouble("Device Voltage", Direction.BIDIR, 12);
      servoVoltage = device.createDouble("Servo Voltage", Direction.BIDIR, 7);
      current = device.createDouble("Device Current", Direction.BIDIR, 0);
      for (int i = 0; i < CHANNELS; i++) {
        pulseValues[i] = device.createInt("Channel " + i + " Pulse Width", Direction.OUTPUT, 0);
        enabledValues[i] = device.createBoolean("Channel " + i + " Enabled", Direction.OUTPUT, false);
        poweredValues[i] = device.createBoolean("Channel " + i + " Powered", Direction.OUTPUT, false);
      }
      bankPeriods[0] = device.createInt("Bank 0-2 Pulse Period", Direction.OUTPUT, 20000);
      bankPeriods[1] = device.createInt("Bank 3-5 Pulse Period", Direction.OUTPUT, 20000);
    }

    short pulse(int channel) {
      return (short) pulseWidths[channel];
    }
  }

  private static final Map<Long, Hub> HUBS = new HashMap<>();

  private CANServoHubJNIImpl() {}

  private static int key(int bus, int id) {
    return bus << 8 | id;
  }

  private static Hub hub(long handle) {
    synchronized (RevSim.LOCK) {
      return HUBS.get(handle);
    }
  }

  public static int c_ServoHub_RegisterId(int busId, int deviceId) {
    synchronized (RevSim.LOCK) {
      boolean taken = HUBS.values().stream().anyMatch(h -> h.key == key(busId, deviceId));
      return taken ? RevSim.DUPLICATE_CAN_ID : RevSim.OK;
    }
  }

  public static long c_ServoHub_Create(int busId, int deviceId) {
    synchronized (RevSim.LOCK) {
      long handle = RevSim.nextHandle();
      HUBS.put(handle, new Hub(busId, deviceId));
      return handle;
    }
  }

  public static void c_ServoHub_Close(long handle) {
    synchronized (RevSim.LOCK) {
      Hub hub = HUBS.remove(handle);
      if (hub != null && hub.device != null) {
        hub.device.close();
      }
    }
  }

  public static void c_ServoHub_Destroy(long handle) {
    c_ServoHub_Close(handle);
  }

  public static int c_ServoHub_GetParameterType(int paramId) {
    if (paramId < 0 || paramId >= DEFAULTS.length) {
      return 0;
    }
    return paramId >= ServoHubParameter.kChannel0_DisableBehavior.value ? Params.BOOL : Params.INT32;
  }

  public static int c_ServoHub_Configure(long handle, String flattenedString, boolean resetSafeParameters) {
    synchronized (RevSim.LOCK) {
      Hub hub = hub(handle);
      if (hub != null) {
        if (resetSafeParameters) {
          hub.params.reset();
        }
        hub.params.apply(flattenedString);
      }
      return RevSim.OK;
    }
  }

  public static int c_ServoHub_ConfigureAsync(long handle, String flattenedString, boolean resetSafeParameters) {
    return c_ServoHub_Configure(handle, flattenedString, resetSafeParameters);
  }

  public static void c_ServoHub_GetChannelPulseRange(long handle, int channel, PulseRange pulseRange) {
    synchronized (RevSim.LOCK) {
      Hub hub = hub(handle);
      if (hub != null) {
        pulseRange.minPulse_us = hub.params.getInt(channel * PULSE_PARAMETERS);
        pulseRange.centerPulse_us = hub.params.getInt(channel * PULSE_PARAMETERS + 1);
        pulseRange.maxPulse_us = hub.params.getInt(channel * PULSE_PARAMETERS + 2);
      }
    }
  }

  public static boolean c_ServoHub_GetChannelDisableBehavior(long handle, int channel) {
    synchronized (RevSim.LOCK) {
      Hub hub = hub(handle);
      return hub != null && hub.params.getBool(ServoHubParameter.kChannel0_DisableBehavior.value + channel);
    }
  }

  public static int c_ServoHub_SetBankPulsePeriod(long handle, int bank, int pulsePeriod_us) {
    synchronized (RevSim.LOCK) {
      Hub hub = hub(handle);
      if (hub != null && hub.device != null) {
        hub.bankPeriods[bank].set(pulsePeriod_us);
      }
      return RevSim.OK;
    }
  }

  public static int c_ServoHub_SetChannelPulseWidth(long handle, int channel, int pulseWidth_us) {
    synchronized (RevSim.LOCK) {
      Hub hub = hub(handle);
      if (hub != null) {
        hub.pulseWidths[channel] = pulseWidth_us;
        if (hub.device != null) {
          hub.pulseValues[channel].set(pulseWidth_us);
        }
      }
      return RevSim.OK;
    }
  }

  public static int c_ServoHub_SetChannelEnabled(long handle, int channel, boolean enabled) {
    synchronized (RevSim.LOCK) {
      Hub hub = hub(handle);
      if (hub != null) {
        hub.enabled[channel] = enabled;
        if (hub.device != null) {
          hub.enabledValues[channel].set(enabled);
        }
      }
      return RevSim.OK;
    }
  }

  public static int c_ServoHub_SetChannelPowered(long handle, int channel, boolean powered) {
    synchronized (RevSim.LOCK) {
      Hub hub = hub(handle);
      if (hub != null && hub.device != null) {
        hub.poweredValues[channel].set(powered);
      }
      return RevSim.OK;
    }
  }

  public static PeriodicStatus0 c_ServoHub_GetPeriodStatus0(long handle) {
    synchronized (RevSim.LOCK) {
      Hub hub = hub(handle);
      boolean live = hub != null && hub.device != null;
      return new PeriodicStatus0(
          live ? hub.voltage.get() : 0,
          live ? hub.servoVoltage.get() : 0,
          live ? hub.current.get() : 0,
          true,
          DriverStationData.get().robotEnabled(),
          CAN_MODE,
          false,
          false,
          RevSim.OK,
          RevSim.timestamp());
    }
  }

  public static PeriodicStatus1 c_ServoHub_GetPeriodStatus1(long handle) {
    // No faults or warnings, active or sticky
    return new PeriodicStatus1(
        false, false, false, false, false, false, false,
        false, false, false, false, false, false, false,
        false, false, false, false, false, false, false,
        false, false, false, false, false, false, false,
        RevSim.OK,
        RevSim.timestamp());
  }

  public static PeriodicStatus2 c_ServoHub_GetPeriodStatus2(long handle) {
    synchronized (RevSim.LOCK) {
      Hub h = hub(handle);
      if (h == null) {
        return new PeriodicStatus2(
            (short) 0, (short) 0, (short) 0, false, false, false, false, false, false, RevSim.OK, RevSim.timestamp());
      }
      return new PeriodicStatus2(
          h.pulse(0), h.pulse(1), h.pulse(2), h.enabled[0], h.enabled[1], h.enabled[2], false, false, false, RevSim.OK, RevSim.timestamp());
    }
  }

  public static PeriodicStatus3 c_ServoHub_GetPeriodStatus3(long handle) {
    synchronized (RevSim.LOCK) {
      Hub h = hub(handle);
      if (h == null) {
        return new PeriodicStatus3(
            (short) 0, (short) 0, (short) 0, false, false, false, false, false, false, RevSim.OK, RevSim.timestamp());
      }
      return new PeriodicStatus3(
          h.pulse(3), h.pulse(4), h.pulse(5), h.enabled[3], h.enabled[4], h.enabled[5], false, false, false, RevSim.OK, RevSim.timestamp());
    }
  }

  public static PeriodicStatus4 c_ServoHub_GetPeriodStatus4(long handle) {
    return new PeriodicStatus4(0, 0, 0, 0, 0, 0, RevSim.OK, RevSim.timestamp());
  }
}
