package dev.project516.frcdevwasm.shim.vendor.revrobotics.sim;

import com.revrobotics.spark.config.SparkParameters;
import dev.project516.frcdevwasm.shim.vendor.revrobotics.sim.Plant.Kind;
import dev.project516.frcdevwasm.sim.DriverStationData;
import org.wpilib.hardware.hal.SimBoolean;
import org.wpilib.hardware.hal.SimDevice;
import org.wpilib.hardware.hal.SimDevice.Direction;
import org.wpilib.hardware.hal.SimDouble;
import org.wpilib.hardware.hal.SimInt;

/**
 * The firmware of one SPARK and the mechanism it drives, a millisecond per {@link #tick}. Written
 * from REVLib's documentation and from what its desktop simulator (2027.0.0-beta-1) does.
 *
 * <p>Everything is in the direction robot code sees: inverting a motor flips its wiring and its
 * encoder together, so it changes nothing here.
 */
public final class Spark {
  // SparkLowLevel.SparkModel
  private static final int MODEL_FLEX = 1;
  private static final int MODEL_LITE = 3;

  // SparkLowLevel.ControlType
  private static final int DUTY_CYCLE = 0;
  private static final int VELOCITY = 1;
  private static final int VOLTAGE = 2;
  private static final int POSITION = 3;
  private static final int CURRENT = 4;
  private static final int MAX_MOTION_POSITION = 5;
  private static final int MAX_MOTION_VELOCITY = 6;

  // CANSparkJNI.SIM_SENSOR_*
  public static final int PRIMARY = 0;
  public static final int ALTERNATE = 1;
  public static final int ABSOLUTE = 2;
  public static final int ANALOG = 3;
  private static final int FORWARD_LIMIT = 4;

  // Strides of the slot parameters
  private static final int PID = 8;
  private static final int FEEDFORWARD = 5;
  private static final int MAX_MOTION = 5;
  private static final int ERROR = 4;

  private static final double DT = 0.001;
  private static final int MAX_MOTION_TICKS = 10;
  private static final int AMBIENT = 25;

  // Per SensorLink: source, target, kind, scale or threshold, offset
  private static final int LINK_SIZE = 5;

  final long handle;
  final int bus;
  final int id;
  private final int model;
  private final int motorType;
  public final Params params = Params.spark();
  final Plant plant = new Plant();
  private final SensorSim[] sensors = new SensorSim[4];
  private final SensorSim.Limit forwardSwitch;
  private final SensorSim.Limit reverseSwitch;

  private int mode;
  private int slot;
  private double setpoint;
  private double arbFeedforward;
  private boolean arbIsDutyCycle;
  private boolean followerPaused;
  private boolean wasFollower;

  /** -1 follows the Driver Station, 0 is disabled, 1 is enabled. */
  private int enableSource = -1;

  private boolean iterating;
  private double[] links = new double[0];

  private double busVolts = 12;
  private double overrideVolts = Double.NaN;
  private double appliedOutput;
  private double appliedVolts;
  private double motorAmps;
  private double rampedOutput;

  private double integral;
  private double previousError;
  private boolean hasPreviousError;

  private boolean profiling;
  /** A new position goal starts from where the mechanism is, not from the old profile. */
  private boolean profileRestarts;
  private int profileTicks;
  private double profilePosition;
  private double profileVelocity;
  private double profileAcceleration;

  private boolean forwardPressed;
  private boolean reversePressed;
  private boolean softForward;
  private boolean softReverse;

  private final SimDevice device;
  private SimDouble busVoltageValue;
  private SimBoolean busOverrideValue;
  private SimDouble outputValue;
  private SimDouble currentValue;
  private SimDouble reportedBusValue;
  private SimDouble positionValue;
  private SimDouble velocityValue;
  private SimDouble setpointValue;
  private SimInt slotValue;
  private SimBoolean[] limitValues;
  private SimDouble plantPositionValue;

  Spark(long handle, int bus, int id, int motorType, int model) {
    this.handle = handle;
    this.bus = bus;
    this.id = id;
    this.motorType = motorType;
    this.model = model;
    resetParameters();
    if (model == MODEL_FLEX) {
      plant.setMotor(6784, 3.6, 211); // NEO Vortex
    } else {
      plant.setMotor(5676, 2.6, 105); // NEO
    }
    String name = (model == MODEL_FLEX ? "SPARK Flex" : model == MODEL_LITE ? "SPARK Lite" : "SPARK MAX") + " [" + bus + "," + id + "]";
    sensors[PRIMARY] = new SensorSim(name + " RELATIVE ENCODER", false);
    sensors[ALTERNATE] = new SensorSim(name + (model == MODEL_FLEX ? " EXTERNAL ENCODER" : " ALTERNATE ENCODER"), false);
    sensors[ABSOLUTE] = new SensorSim(name + " ABSOLUTE ENCODER", false);
    sensors[ANALOG] = new SensorSim(name + " ANALOG SENSOR", true);
    forwardSwitch = new SensorSim.Limit(name + " LIMIT SWITCH (FORWARD)");
    reverseSwitch = new SensorSim.Limit(name + " LIMIT SWITCH (REVERSE)");
    device = SimDevice.create(name);
    if (device != null) {
      createValues();
    }
  }

  private void createValues() {
    busVoltageValue = device.createDouble("Bus Voltage", Direction.INPUT, busVolts);
    busOverrideValue = device.createBoolean("Bus Voltage Override", Direction.INPUT, false);
    outputValue = device.createDouble("Applied Output", Direction.OUTPUT, 0);
    currentValue = device.createDouble("Motor Current", Direction.OUTPUT, 0);
    reportedBusValue = device.createDouble("Reported Bus Voltage", Direction.OUTPUT, busVolts);
    positionValue = device.createDouble("Position", Direction.OUTPUT, 0);
    velocityValue = device.createDouble("Velocity", Direction.OUTPUT, 0);
    setpointValue = device.createDouble("Setpoint", Direction.OUTPUT, 0);
    slotValue = device.createInt("Closed Loop Slot", Direction.OUTPUT, 0);
    limitValues =
        new SimBoolean[] {
          device.createBoolean("Hard Forward Limit", Direction.OUTPUT, false),
          device.createBoolean("Hard Reverse Limit", Direction.OUTPUT, false),
          device.createBoolean("Soft Forward Limit", Direction.OUTPUT, false),
          device.createBoolean("Soft Reverse Limit", Direction.OUTPUT, false),
        };
    plantPositionValue = device.createDouble("Plant Position", Direction.OUTPUT, 0);
  }

  void close() {
    if (device != null) {
      device.close();
    }
    for (SensorSim sensor : sensors) {
      sensor.close();
    }
    forwardSwitch.close();
    reverseSwitch.close();
  }

  void readEdits() {
    if (busOverrideValue != null) {
      overrideVolts = busOverrideValue.get() ? busVoltageValue.get() : Double.NaN;
    }
    for (SensorSim sensor : sensors) {
      sensor.readEdits();
    }
    if (!iterating) {
      plant.position = sensors[PRIMARY].position;
      plant.velocityRpm = sensors[PRIMARY].velocity;
    }
  }

  void publish() {
    sensors[PRIMARY].position = plant.position;
    sensors[PRIMARY].velocity = plant.velocityRpm;
    for (SensorSim sensor : sensors) {
      sensor.publish();
    }
  }

  /** Shows the device's values in the Sim GUI. */
  void show() {
    if (device == null) {
      return;
    }
    outputValue.set(appliedOutput);
    currentValue.set(motorAmps);
    reportedBusValue.set(busVolts);
    positionValue.set(position(PRIMARY));
    velocityValue.set(velocity(PRIMARY));
    setpointValue.set(setpoint);
    slotValue.set(slot);
    limitValues[0].set(forwardPressed);
    limitValues[1].set(reversePressed);
    limitValues[2].set(softForward);
    limitValues[3].set(softReverse);
    plantPositionValue.set(plant.position);
  }

  // what robot code does

  public int model() {
    return model;
  }

  public void resetParameters() {
    params.reset();
    params.setInt(SparkParameters.kCANID.value, id);
    params.setInt(SparkParameters.kMotorType.value, motorType);
  }

  public void command(double value, int controlType, int pidSlot, double feedforward, boolean feedforwardIsDutyCycle) {
    if (isFollower()) {
      return;
    }
    if (wasFollower) {
      stop();
    }
    if (controlType != mode || pidSlot != slot) {
      resetLoop();
    } else if (value != setpoint && controlType == MAX_MOTION_POSITION) {
      profileRestarts = true;
    }
    setpoint = value;
    mode = controlType;
    slot = pidSlot;
    arbFeedforward = feedforward;
    arbIsDutyCycle = feedforwardIsDutyCycle;
  }

  private void resetLoop() {
    integral = 0;
    hasPreviousError = false;
    profiling = false;
    profilePosition = 0;
    profileVelocity = 0;
    profileAcceleration = 0;
  }

  public boolean isFollower() {
    return !followerPaused && params.getInt(SparkParameters.kFollowerModeLeaderId) != 0;
  }

  public void setFollowerPaused(boolean paused) {
    followerPaused = paused;
    stop();
  }

  private void stop() {
    wasFollower = false;
    resetLoop();
    setpoint = 0;
    mode = DUTY_CYCLE;
    arbFeedforward = 0;
  }

  public void setIntegral(double value) {
    integral = value;
  }

  public void setEncoderPosition(int sensor, double value) {
    sensors[sensor].offset += value - position(sensor);
  }

  // what simulation code does

  public void setEnableSource(int source) {
    enableSource = source;
  }

  public void setMotor(double freeSpeedRpm, double stallTorque, double stallAmps) {
    plant.setMotor(freeSpeedRpm, stallTorque, stallAmps);
  }

  public void iterate(double velocityRpm, boolean hasPosition, double rotations) {
    iterating = true;
    plant.velocityRpm = velocityRpm;
    if (hasPosition) {
      plant.position = rotations;
    }
    publish();
  }

  public void setPlant(
      int kind, double mass, double inertia, double gearRatio, double radius, double length, boolean limited, double min, double max) {
    iterating = false;
    plant.kind = Kind.values()[kind];
    plant.mass = mass;
    plant.inertia = inertia;
    plant.gearRatio = gearRatio;
    plant.radius = radius;
    plant.length = length;
    plant.limited = limited;
    plant.minTravel = min;
    plant.maxTravel = max;
    plant.load = 0;
  }

  public void readPlant(double[] out) {
    double[] values = {
      plant.kind.ordinal(), plant.mass, plant.inertia, plant.gearRatio, plant.radius, plant.length, plant.limited ? 1 : 0, plant.minTravel, plant.maxTravel
    };
    System.arraycopy(values, 0, out, 0, values.length);
  }

  /** Returns false, and changes nothing, for a force on a rotating mechanism or a torque on an elevator. */
  public boolean setLoad(double load, boolean isForce) {
    if (isForce != (plant.kind == Kind.ELEVATOR)) {
      return false;
    }
    plant.load = load;
    return true;
  }

  public void setLinks(double[] packed) {
    links = packed.clone();
  }

  public double[] links() {
    return links.clone();
  }

  public void overrideBusVoltage(double volts) {
    overrideVolts = volts;
    if (busOverrideValue != null) {
      busOverrideValue.set(!Double.isNaN(volts));
      if (!Double.isNaN(volts)) {
        busVoltageValue.set(volts);
      }
    }
  }

  public void createSensor(int sensor) {
    if (sensor < FORWARD_LIMIT) {
      sensors[sensor].create();
    } else {
      (sensor == FORWARD_LIMIT ? forwardSwitch : reverseSwitch).create();
    }
  }

  public void moveSensor(int sensor, double position) {
    // The state that iterate() hands over owns the primary encoder
    if (sensor == PRIMARY) {
      if (iterating) {
        return;
      }
      plant.position = position;
    }
    if (sensors[sensor].position != position) {
      sensors[sensor].position = position;
      sensors[sensor].offset = 0;
    }
    publish();
  }

  public void spinSensor(int sensor, double rpm) {
    if (sensor == PRIMARY) {
      if (iterating) {
        return;
      }
      plant.velocityRpm = rpm;
    }
    sensors[sensor].velocity = rpm;
    publish();
  }

  // what the device reports

  public double position(int sensor) {
    SensorSim s = sensors[sensor];
    return switch (sensor) {
      case PRIMARY -> plant.position + s.offset;
      case ALTERNATE -> (params.getBool(SparkParameters.kAltEncoderInverted) ? -s.position : s.position) + s.offset;
      case ABSOLUTE -> {
        double turns = s.position - params.getFloat(SparkParameters.kDutyCycleOffset);
        double low = params.getFloat(SparkParameters.kDutyCycleRangeOffset) - 0.5;
        yield wrap(params.getBool(SparkParameters.kDutyCycleInverted) ? -turns : turns, low, 1);
      }
      default -> params.getBool(SparkParameters.kAnalogInverted) ? -s.position : s.position;
    };
  }

  public double velocity(int sensor) {
    boolean inverted =
        switch (sensor) {
          case PRIMARY -> false;
          case ALTERNATE -> params.getBool(SparkParameters.kAltEncoderInverted);
          case ABSOLUTE -> params.getBool(SparkParameters.kDutyCycleInverted);
          default -> params.getBool(SparkParameters.kAnalogInverted);
        };
    double rpm = sensor == PRIMARY ? plant.velocityRpm : sensors[sensor].velocity;
    return inverted ? -rpm : rpm;
  }

  /** The analog sensor's voltage, or a sensor's position before the device's own offsets. */
  public double rawPosition(int sensor) {
    return sensors[sensor].position;
  }

  public double appliedOutput() {
    return appliedOutput;
  }

  public double appliedVolts() {
    return appliedVolts;
  }

  public double busVolts() {
    return busVolts;
  }

  public double motorAmps() {
    return motorAmps;
  }

  public int temperature() {
    return AMBIENT;
  }

  public boolean forwardPressed() {
    return forwardPressed;
  }

  public boolean reversePressed() {
    return reversePressed;
  }

  public boolean softForward() {
    return softForward;
  }

  public boolean softReverse() {
    return softReverse;
  }

  public boolean inverted() {
    return params.getBool(SparkParameters.kInverted);
  }

  public double setpoint() {
    return setpoint;
  }

  public int slot() {
    return slot;
  }

  public double integral() {
    return integral;
  }

  public double profilePosition() {
    return profilePosition;
  }

  public double profileVelocity() {
    return profileVelocity;
  }

  public boolean atSetpoint() {
    double error =
        switch (mode) {
          case POSITION, MAX_MOTION_POSITION -> positionError(setpoint, position(feedback()));
          case VELOCITY, MAX_MOTION_VELOCITY -> setpoint - velocity(feedback());
          case CURRENT -> setpoint - motorAmps;
          default -> Double.NaN;
        };
    return Math.abs(error) <= allowedError();
  }

  private double allowedError() {
    return params.getFloat(SparkParameters.kAllowedClosedLoopError_0, slot, ERROR);
  }

  public boolean enabled() {
    return enableSource < 0 ? DriverStationData.get().robotEnabled() : enableSource > 0;
  }

  /** The draw on the battery. A device that nothing moves draws none, as in REVLib's simulator. */
  double supplyAmps() {
    return plant.kind == Kind.NONE && !iterating ? 0 : plant.current(appliedVolts) * appliedOutput;
  }

  // firmware

  void tick(double batteryVolts, boolean robotEnabled) {
    busVolts = Double.isNaN(overrideVolts) ? batteryVolts : overrideVolts;
    if (!iterating) {
      for (int i = 0; i + LINK_SIZE <= links.length; i += LINK_SIZE) {
        applyLink(i);
      }
    }
    readSwitches();
    boolean follower = isFollower();
    if (wasFollower && !follower) {
      stop(); // the leader's output is not a setpoint of its own
    }
    wasFollower = follower;

    boolean on = enableSource < 0 ? robotEnabled : enableSource > 0;
    if (on) {
      appliedOutput = limit(follower ? followLeader() : ramp(control()));
    } else {
      appliedOutput = 0;
      rampedOutput = 0;
      hasPreviousError = false;
      profiling = false;
    }
    appliedVolts = appliedOutput * busVolts;
    double limitAmps = params.getInt(SparkParameters.kSmartCurrentStallLimit);
    if (limitAmps > 0 && busVolts > 0) {
      appliedVolts = plant.limitCurrent(appliedVolts, limitAmps);
      appliedOutput = appliedVolts / busVolts;
    }
    double amps = plant.current(appliedVolts);
    motorAmps = on ? Math.max(0, appliedVolts < 0 ? -amps : amps) : 0;

    if (iterating) {
      plant.position += plant.velocityRpm / 60 * DT;
    } else {
      plant.step(appliedVolts, DT);
    }
    for (int i = ALTERNATE; i <= ANALOG; i++) {
      sensors[i].step(DT);
    }
  }

  private void applyLink(int at) {
    double source =
        switch ((int) links[at]) {
          case 0 -> position(PRIMARY);
          case 1 -> velocity(PRIMARY);
          case 2 -> appliedOutput;
          case 3 -> busVolts;
          case 4 -> motorAmps;
          default -> setpoint;
        };
    int target = (int) links[at + 1];
    double linear = source * links[at + 3] + links[at + 4];
    switch (target) {
      case 0, 2 -> sensors[target == 0 ? ALTERNATE : ABSOLUTE].position = linear;
      case 1, 3 -> sensors[target == 1 ? ALTERNATE : ABSOLUTE].velocity = linear;
      case 4 -> sensors[ANALOG].position = linear;
      default -> {
        boolean pressed = links[at + 2] == 1 ? source > links[at + 3] : source < links[at + 3];
        (target == 5 ? forwardSwitch : reverseSwitch).set(pressed);
      }
    }
  }

  private void readSwitches() {
    boolean forward = forwardSwitch.pressed();
    boolean reverse = reverseSwitch.pressed();
    if (forward && !forwardPressed) {
      setPositionAtSwitch(SparkParameters.kHardLimitFwdEn, SparkParameters.kLimitSwitchFwdPosition);
    }
    if (reverse && !reversePressed) {
      setPositionAtSwitch(SparkParameters.kHardLimitRevEn, SparkParameters.kLimitSwitchRevPosition);
    }
    forwardPressed = forward;
    reversePressed = reverse;
  }

  /** LimitSwitchConfig.Behavior: bit 0 stops the motor, bit 1 sets the position. */
  private void setPositionAtSwitch(SparkParameters behavior, SparkParameters position) {
    int sensor = sensorOf(params.getInt(SparkParameters.kLimitSwitchPositionSensor));
    if ((params.getInt(behavior) & 2) != 0 && (sensor == PRIMARY || sensor == ALTERNATE)) {
      setEncoderPosition(sensor, params.getFloat(position));
    }
  }

  private double limit(double output) {
    double position = position(feedback());
    softForward = params.getBool(SparkParameters.kSoftLimitFwdEn) && position >= params.getFloat(SparkParameters.kSoftLimitForward);
    softReverse = params.getBool(SparkParameters.kSoftLimitRevEn) && position <= params.getFloat(SparkParameters.kSoftLimitReverse);
    boolean hardForward = forwardPressed && (params.getInt(SparkParameters.kHardLimitFwdEn) & 1) != 0;
    boolean hardReverse = reversePressed && (params.getInt(SparkParameters.kHardLimitRevEn) & 1) != 0;
    if ((output > 0 && (softForward || hardForward)) || (output < 0 && (softReverse || hardReverse))) {
      return 0;
    }
    return Math.max(-1, Math.min(1, output));
  }

  private double followLeader() {
    Spark leader = RevSim.find(bus, params.getInt(SparkParameters.kFollowerModeLeaderId));
    setpoint = leader == null ? 0 : leader.appliedOutput;
    return setpoint;
  }

  private double ramp(double output) {
    // Configured as seconds to full output, stored as output per second
    double rate = params.getFloat(mode == DUTY_CYCLE || mode == VOLTAGE ? SparkParameters.kOpenLoopRampRate : SparkParameters.kClosedLoopRampRate);
    double wanted = Math.max(-1, Math.min(1, output));
    double step = rate > 0 ? rate * DT : 2;
    rampedOutput += Math.max(-step, Math.min(step, wanted - rampedOutput));
    return rampedOutput;
  }

  private double control() {
    if (busVolts <= 0) {
      return 0;
    }
    double output =
        switch (mode) {
          case DUTY_CYCLE -> setpoint;
          case VOLTAGE -> setpoint / busVolts;
          default -> closedLoop();
        };
    output += arbIsDutyCycle ? arbFeedforward : arbFeedforward / busVolts;
    double nominal = params.getFloat(SparkParameters.kCompensatedNominalVoltage);
    if (params.getInt(SparkParameters.kVoltageCompensationMode) != 0 && nominal > 0) {
      output *= nominal / busVolts;
    }
    return output;
  }

  private static int sensorOf(int feedbackSensor) {
    return switch (feedbackSensor) {
      case 2 -> ANALOG;
      case 3 -> ALTERNATE;
      case 4 -> ABSOLUTE;
      default -> PRIMARY;
    };
  }

  private int feedback() {
    return sensorOf(params.getInt(SparkParameters.kClosedLoopControlSensor));
  }

  private double closedLoop() {
    int sensor = feedback();
    double position = position(sensor);
    double velocity = velocity(sensor);
    double volts = 0;
    double error;
    switch (mode) {
      case VELOCITY -> {
        error = setpoint - velocity;
        volts = velocityFeedforward(setpoint, 0);
      }
      case POSITION -> {
        error = positionError(setpoint, position);
        if (Math.abs(error) <= allowedError()) {
          integral = 0;
          previousError = error;
          return 0;
        }
        volts = kS() * Math.signum(error) + gravityFeedforward(position);
      }
      case CURRENT -> error = setpoint - motorAmps;
      case MAX_MOTION_POSITION -> {
        profile(position, velocity, true);
        if (allowedError() > 0 && Math.abs(positionError(setpoint, position)) <= allowedError()) {
          integral = 0;
          return 0;
        }
        error = positionError(profilePosition, position);
        volts = velocityFeedforward(profileVelocity, profileAcceleration) + gravityFeedforward(position);
      }
      case MAX_MOTION_VELOCITY -> {
        profile(position, velocity, false);
        error = profileVelocity - velocity;
        volts = velocityFeedforward(profileVelocity, profileAcceleration);
      }
      default -> {
        return 0;
      }
    }
    double output = pid(error) + volts / busVolts;
    double min = params.getFloat(SparkParameters.kOutputMin_0, slot, PID);
    double max = params.getFloat(SparkParameters.kOutputMax_0, slot, PID);
    return Math.max(min, Math.min(max, output));
  }

  /** The I and D terms count in firmware ticks of a millisecond. The accumulator holds output, not error. */
  private double pid(double error) {
    double zone = params.getFloat(SparkParameters.kIZone_0, slot, PID);
    if (zone != 0 && Math.abs(error) > zone) {
      integral = 0;
    } else {
      integral += params.getFloat(SparkParameters.kI_0, slot, PID) * error;
      double max = params.getFloat(SparkParameters.kIMaxAccum_0, slot, ERROR);
      if (max > 0) {
        integral = Math.max(-max, Math.min(max, integral));
      }
    }
    double derivative = hasPreviousError ? error - previousError : 0;
    previousError = error;
    hasPreviousError = true;
    return params.getFloat(SparkParameters.kP_0, slot, PID) * error
        + integral
        + params.getFloat(SparkParameters.kD_0, slot, PID) * derivative;
  }

  private double kS() {
    return params.getFloat(SparkParameters.kS_0, slot, FEEDFORWARD);
  }

  private double velocityFeedforward(double rpm, double rpmPerSecond) {
    return kS() * Math.signum(rpm)
        + params.getFloat(SparkParameters.kV_0, slot, PID) * rpm
        + params.getFloat(SparkParameters.kA_0, slot, FEEDFORWARD) * rpmPerSecond;
  }

  private double gravityFeedforward(double position) {
    double kCos = params.getFloat(SparkParameters.kCos_0, slot, FEEDFORWARD);
    double turns = kCos == 0 ? 0 : position * params.getFloat(SparkParameters.kCosRatio_0, slot, FEEDFORWARD);
    return params.getFloat(SparkParameters.kG_0, slot, FEEDFORWARD) + kCos * Math.cos(2 * Math.PI * turns);
  }

  private double positionError(double target, double position) {
    double error = target - position;
    if (params.getBool(SparkParameters.kPositionPIDWrapEnable)) {
      double range = params.getFloat(SparkParameters.kPositionPIDMaxInput) - params.getFloat(SparkParameters.kPositionPIDMinInput);
      if (range > 0) {
        return wrap(error, -range / 2, range);
      }
    }
    return error;
  }

  private static double wrap(double value, double low, double range) {
    double turns = (value - low) / range;
    return low + (turns - Math.floor(turns)) * range;
  }

  /** MAXMotion moves its profile every 10 ms. */
  private void profile(double position, double velocity, boolean toPosition) {
    if (!profiling) {
      profiling = true;
      profileTicks = 0;
      profilePosition = position;
      profileVelocity = velocity;
      profileAcceleration = 0;
    }
    if (++profileTicks < MAX_MOTION_TICKS) {
      return;
    }
    profileTicks = 0;
    double accel = params.getFloat(SparkParameters.kMAXMotionMaxAccel_0, slot, MAX_MOTION);
    double allowed = params.getFloat(SparkParameters.kMAXMotionAllowedProfileError_0, slot, MAX_MOTION);
    double before = profileVelocity;
    double dt = MAX_MOTION_TICKS * DT;
    if (toPosition) {
      double cruise = params.getFloat(SparkParameters.kMAXMotionCruiseVelocity_0, slot, MAX_MOTION);
      if (cruise <= 0 || accel <= 0) {
        return;
      }
      // A mechanism that fell behind the profile gets a new one from where it is
      if (profileRestarts || Math.abs(positionError(profilePosition, position)) > allowed) {
        profileRestarts = false;
        profilePosition = position;
        profileVelocity = velocity;
        before = velocity;
      }
      double goal = profilePosition + positionError(setpoint, profilePosition);
      trapezoid(goal, cruise / 60, accel / 60, dt);
    } else {
      double remaining = setpoint - profileVelocity;
      double step = accel * dt;
      profileVelocity = Math.abs(remaining) <= allowed ? setpoint : profileVelocity + Math.max(-step, Math.min(step, remaining));
    }
    profileAcceleration = Math.max(-accel, Math.min(accel, (profileVelocity - before) / dt));
  }

  /**
   * Moves the profile along a trapezoid that ends at rest at the goal. WPILib's TrapezoidProfile does the same, but
   * loads JDK classes that nothing else needs, which stalls the first enabled loop for seconds on a slow network.
   */
  private void trapezoid(double goal, double cruise, double accel, double dt) {
    double direction = goal < profilePosition ? -1 : 1;
    double distance = Math.abs(goal - profilePosition);
    double start = Math.min(cruise, direction * profileVelocity / 60);
    // The part of a full trapezoid, from rest to rest, that lies before the present velocity
    double skipped = start / accel;
    double full = distance + skipped * skipped * accel / 2;
    double accelTime = Math.min(cruise / accel, Math.sqrt(full / accel));
    double cruiseTime = Math.max(0, full - accelTime * accelTime * accel) / cruise;
    double accelEnd = accelTime - skipped;
    double left = accelEnd + cruiseTime + accelTime - dt;
    double velocity;
    double remaining;
    if (left <= 0) {
      velocity = 0;
      remaining = 0;
    } else if (dt < accelEnd) {
      velocity = start + accel * dt;
      remaining = distance - (start + velocity) / 2 * dt;
    } else if (left > accelTime) {
      velocity = accelTime * accel;
      remaining = velocity * (left - accelTime) + accelTime * accelTime * accel / 2;
    } else {
      velocity = left * accel;
      remaining = left * left * accel / 2;
    }
    profilePosition = goal - direction * remaining;
    profileVelocity = direction * velocity * 60;
  }
}
