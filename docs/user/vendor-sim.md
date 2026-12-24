# Vendor simulation

Vendor jars are downloaded by the browser and transformed there by `NativeStubber`, which finds the
Impl classes through the `impls.txt` index in the tools jar. Each native method calls a static method of the
same name in a handwritten Impl class when one exists, and otherwise returns a default. This page
lists what the Impl classes emulate and where they approximate. The desktop vendor libraries run
device firmware in a native sim library. Here the firmware is Java in
`packages/java/shim-2027/src/dev/project516/frcdevwasm/shim/vendor`.

## Time

Devices catch up to the HAL clock whenever the program touches them, so
`SimHooks.pauseTiming`, `stepTiming` and the Sim GUI pause and step control them. The 1 kHz
firmware loop runs once per catch-up with the elapsed time, capped at 0.1 s, and the output is the
one the firmware would hold at that moment. All JNI entry points share one lock.

REVLib's devices catch up a millisecond at a time instead, as in REV's simulator. On a running clock they skip whatever is
more than 0.1 s behind.

## Phoenix 6

| Area | State |
| --- | --- |
| Configs | Apply and refresh read back, defaults included, for every device. Partial configs merge. |
| Enable | Output is neutral while the Driver Station is disabled. |
| TalonFX open loop | DutyCycleOut, VoltageOut, TorqueCurrentFOC, NeutralOut, CoastOut, StaticBrake, ModulateVBatOut. |
| TalonFX followers | Follower (aligned or opposed, with both inverts) and StrictFollower. |
| TalonFX closed loop | Position, Velocity, MotionMagic, MotionMagicExpo, MotionMagicVelocity and the Dynamic variants, in Voltage, DutyCycle and TorqueCurrentFOC. |
| Gains | kP, kI, kD, kS (velocity sign or closed loop sign), kV, kA, kG (static or arm cosine with offset), slots 0 to 2, FeedForward, continuous wrap. |
| Ratios | SensorToMechanismRatio, RotorToSensorRatio, and Remote, Fused or Sync CANcoder and Pigeon 2 yaw as the feedback sensor. |
| Limits | Peak duty, peak voltage, neutral deadband, supply voltage, voltage and duty ramps, stator and supply current limits (from the motor model, see below), and the dynamic current limits of a request. |
| Signals | MotorVoltage, DutyCycle, TorqueCurrent, StatorCurrent, SupplyCurrent, SupplyVoltage, rotor and mechanism Position and Velocity, ClosedLoopReference, Error, Output and its terms, MotionMagic state, enable state. Everything else reads zero. |
| TalonFXSimState | `setRawRotorPosition`, `addRotorPosition`, `setRotorVelocity`, `setRotorAcceleration`, `setSupplyVoltage`, `getMotorVoltage`, `getTorqueCurrent`, `getSupplyCurrent`, orientation. `setPosition` survives later raw updates. |
| CANcoder | Raw position integrates with homing, sensor direction, magnet offset, absolute position wrap, velocity. |
| Pigeon 2 and 3 | Raw yaw integrates with `setYaw`, pitch, roll, angular velocity, quaternion and gravity vector from the angles. |
| Swerve | `SwerveSim`: Idle, Coast, SwerveDriveBrake, FieldCentric, RobotCentric, PointWheelsAt, ApplyRobotSpeeds, ApplyFieldSpeeds, the SysId requests, Java requests, module state and position, a WPILib pose estimator over the module positions and Pigeon yaw, `resetPose`, `seedFieldCentric`, `tareEverything`, `addVisionMeasurement`, `samplePoseAt`, telemetry callback. `updateSimState` moves the pose through the module and Pigeon sim states. |

Approximations:

- The motor model is a Kraken X60 (366 A stall, 500 rpm per volt) or X44. Torque current requests
  convert to voltage as `I * R + back EMF`. Current limits clamp that estimate. The sim state's
  motor type selects the constants.
- Motion Magic jerk is ignored, so a nonzero jerk gives a trapezoid. Expo uses WPILib's
  `ExponentialProfile` with a 12 V input.
- Position and velocity signals do not model sensor filtering or latency. Acceleration comes from
  the sim state, or from the rotor velocity change between updates.
- Swerve control and odometry tick at most every 10 ms, at the rate the program touches the
  devices, not at the configured odometry frequency. The telemetry callback runs at 50 Hz.
  Wheel force feedforward and slip current are ignored.
- `seedFieldCentric(rotation)` resets the pose rotation. `tareEverything` also zeroes the drive
  motor positions.
- Not emulated, reads defaults: TalonFXS, CANrange, CANdi, CANdle, differential requests, animations,
  Orchestra, the signal logger, hoot replay, hardware and software limit switches, faults,
  temperature (25 C) and the Sim GUI device views.
- Devices on different CAN buses with the same id share state.
- Phoenix 6 26.50, 26.70 and 27.0 work. Swerve needs 27.0, because the swerve simulation of the
  alpha releases calls a method that WPILib 2027.1-1 renamed.
- The lower supply current limit and its time are ignored.

## REVLib

Checked against the simulator in REV's desktop library, 2027.0.0-beta-1. Robot code on the 2027 alphas runs too, but their
`SparkSim.iterate` closed loops do not.

| Area | State |
| --- | --- |
| Devices | SPARK MAX, SPARK Flex and SPARK Lite. |
| Configs | `configure` with both reset modes, `configAccessor`, and the defaults of the firmware. |
| Control | Duty cycle, voltage, velocity, position, current, MAXMotion position and velocity, arbitrary feedforward, followers, ramps, voltage compensation. |
| Closed loop | kP, kI, kD, kS, kV, kA, kG, kCos, I zone, max I accumulation, output range, allowed error and position wrap, in all four slots, on the primary, alternate or external, absolute or analog sensor. |
| Limits | Smart current limit, soft limits, limit switches and their set-position behavior. |
| `REVPlant` | Motor shaft (what a SPARK drives until told otherwise), flywheel, elevator and arm, with travel limits and `setLoad`. |
| `SparkSim` | `iterate`, `getState`, enable and disable, bus voltage, sensor links, and the sensor and limit switch sims. |
| `REVSim` | The battery with its sag and added loads, and the robot controller's input voltage. `REVSimExtension` works in tests. |
| Servo Hub | Channel commands and configs read back and show in the Sim GUI. |

Approximations:

- Status frames are always on and current. On a robot, and in REV's simulator, a value arrives up to one frame period
  late, and the first read of some values fails while the frame turns on.
- Encoder velocity is exact, without the measurement filter's delay.
- The smart current limit is the stall limit at every speed.
- REV's simulator reports no current while the output is negative, never reports `isAtSetpoint`, and applies kCos as if
  the arm were horizontal. Here all three follow REV's documentation.
- MAXMotion position control barely moves until `allowedProfileError` is set, as in REV's simulator: at its default of 0,
  any lag restarts the profile.
- Not emulated: faults, motor heating, the D filter, sensor noise, the realistic CAN bus, the
  simulator websocket and a detached encoder as the feedback sensor.
- The MAXSpline encoder and CAN encoder adapter keep the position that robot code sets, and nothing turns them. The A301
  reads as idle.

## ReduxLib

Reports its own version so the library starts. Devices read as idle.
