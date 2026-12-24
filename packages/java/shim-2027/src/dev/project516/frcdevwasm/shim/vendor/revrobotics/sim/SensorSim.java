package dev.project516.frcdevwasm.shim.vendor.revrobotics.sim;

import org.wpilib.hardware.hal.SimBoolean;
import org.wpilib.hardware.hal.SimDevice;
import org.wpilib.hardware.hal.SimDevice.Direction;
import org.wpilib.hardware.hal.SimDouble;

/**
 * A sensor of a SPARK as robot simulation code and the Sim GUI see it. An edit of the simulation
 * device's values moves the sensor.
 */
final class SensorSim {
  private final String name;
  private final boolean analog;
  double position;
  double velocity;
  /** Added by setting the encoder's position on the device. */
  double offset;

  private SimDevice device;
  private SimDouble positionValue;
  private SimDouble analogPosition;
  private SimDouble velocityValue;
  private double shownPosition;
  private double shownVelocity;

  SensorSim(String name, boolean analog) {
    this.name = name;
    this.analog = analog;
  }

  void create() {
    if (device != null) {
      return;
    }
    device = SimDevice.create(name);
    if (device == null) {
      return;
    }
    // An analog sensor is set by its voltage, and one volt reads as one rotation
    positionValue = device.createDouble(analog ? "Voltage" : "Position", Direction.INPUT, position);
    if (analog) {
      analogPosition = device.createDouble("Position", Direction.OUTPUT, position);
    }
    velocityValue = device.createDouble("Velocity", analog ? Direction.OUTPUT : Direction.INPUT, velocity);
    shownPosition = position;
    shownVelocity = velocity;
  }

  void close() {
    if (device != null) {
      device.close();
      device = null;
      positionValue = null;
      analogPosition = null;
      velocityValue = null;
    }
  }

  /** Takes over what was edited since {@link #publish}. */
  void readEdits() {
    if (positionValue != null && positionValue.get() != shownPosition) {
      position = positionValue.get();
    }
    if (velocityValue != null && velocityValue.get() != shownVelocity) {
      velocity = velocityValue.get();
    }
  }

  void publish() {
    if (positionValue != null && position != shownPosition) {
      positionValue.set(position);
      if (analogPosition != null) {
        analogPosition.set(position);
      }
      shownPosition = position;
    }
    if (velocityValue != null && velocity != shownVelocity) {
      velocityValue.set(velocity);
      shownVelocity = velocity;
    }
  }

  void step(double dt) {
    position += velocity / 60 * dt;
  }

  /** A limit switch: a device with one boolean. */
  static final class Limit {
    private final String name;
    private SimDevice device;
    private SimBoolean value;

    Limit(String name) {
      this.name = name;
    }

    void create() {
      if (device == null) {
        device = SimDevice.create(name);
        value = device == null ? null : device.createBoolean("Is Pressed", Direction.INPUT, false);
      }
    }

    boolean pressed() {
      return value != null && value.get();
    }

    void set(boolean pressed) {
      create();
      if (value != null && value.get() != pressed) {
        value.set(pressed);
      }
    }

    void close() {
      if (device != null) {
        device.close();
        device = null;
        value = null;
      }
    }
  }
}
