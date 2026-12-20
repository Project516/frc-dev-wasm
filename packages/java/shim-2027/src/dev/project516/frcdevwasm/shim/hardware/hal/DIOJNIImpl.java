package dev.project516.frcdevwasm.shim.hardware.hal;

import dev.project516.frcdevwasm.sim.DigitalPorts;
import dev.project516.frcdevwasm.sim.DigitalPorts.Port;
import dev.project516.frcdevwasm.sim.DioData;
import dev.project516.frcdevwasm.sim.Handles;
import dev.project516.frcdevwasm.sim.Ports;
import dev.project516.frcdevwasm.sim.Sim;
import dev.project516.frcdevwasm.sim.Status;

/** Port of hal/src/main/native/sim/DIO.cpp and the DIOJNI wrappers. */
public final class DIOJNIImpl {
  private DIOJNIImpl() {}

  private static Port port(int handle) {
    Port p = DigitalPorts.get(handle, Handles.DIO);
    if (p == null) {
      Status.check(Status.HAL_HANDLE_ERROR);
    }
    return p;
  }

  public static int initializeDIOPort(int channel, boolean input) {
    Sim.ensureInitialized();
    if (channel < 0 || channel >= Ports.DIGITAL_CHANNELS) {
      Status.indexOutOfRange(
          Status.RESOURCE_OUT_OF_RANGE,
          "Invalid Index for DIO",
          0,
          Ports.DIGITAL_CHANNELS - 1,
          channel);
      Status.checkForceThrow(Status.HAL_USE_LAST_ERROR);
      return 0;
    }
    DigitalPorts.Allocation a = DigitalPorts.allocate(channel, Handles.DIO, "DIO");
    if (a.status != 0) {
      Status.checkForceThrow(a.status);
      return 0;
    }
    a.port.channel = channel;
    DioData data = DioData.get(channel);
    data.initialized.set(true);
    data.isInput.set(input);
    data.simDevice = 0;
    data.value.set(true);
    a.port.previousAllocation = Status.allocationLocation();
    return a.handle;
  }

  public static boolean checkDIOChannel(int channel) {
    return channel < Ports.DIGITAL_CHANNELS && channel >= 0;
  }

  public static void freeDIOPort(int id) {
    if (id == Handles.INVALID) {
      return;
    }
    Port p = DigitalPorts.get(id, Handles.DIO);
    DigitalPorts.free(id, Handles.DIO);
    if (p != null) {
      DioData.get(p.channel).initialized.set(false);
    }
  }

  public static void setDIOSimDevice(int handle, int device) {
    Port p = DigitalPorts.get(handle, Handles.DIO);
    if (p != null) {
      DioData.get(p.channel).simDevice = device;
    }
  }

  public static void setDIO(int id, boolean value) {
    Port p = port(id);
    if (p == null) {
      return;
    }
    DioData data = DioData.get(p.channel);
    if (data.isInput.get()) {
      Status.check(
          Status.setLastError(
              Status.PARAMETER_OUT_OF_RANGE, "Cannot set output of an input channel"));
      return;
    }
    data.value.set(value);
  }

  public static void setDIODirection(int id, boolean input) {
    Port p = port(id);
    if (p != null) {
      DioData.get(p.channel).isInput.set(input);
    }
  }

  public static boolean getDIO(int id) {
    Port p = port(id);
    return p != null && DioData.get(p.channel).value.get();
  }

  public static boolean getDIODirection(int id) {
    Port p = port(id);
    return p != null && DioData.get(p.channel).isInput.get();
  }
}
