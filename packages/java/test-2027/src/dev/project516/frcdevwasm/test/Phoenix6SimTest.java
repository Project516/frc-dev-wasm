package dev.project516.frcdevwasm.test;

/**
 * Phoenix 6 device firmware on the shim: control requests and closed loops with a WPILib physics
 * model in the loop. Time is paused and stepped, so runs are deterministic.
 */
public final class Phoenix6SimTest {
  private Phoenix6SimTest() {}

  private static final String IMPORTS =
      """
      package probe;

      import com.ctre.phoenix6.CANBus;
      import com.ctre.phoenix6.StatusCode;
      import com.ctre.phoenix6.configs.*;
      import com.ctre.phoenix6.controls.*;
      import com.ctre.phoenix6.hardware.*;
      import com.ctre.phoenix6.signals.*;
      import com.ctre.phoenix6.sim.*;
      import org.wpilib.hardware.hal.HAL;
      import org.wpilib.math.system.DCMotor;
      import org.wpilib.math.system.Models;
      import org.wpilib.simulation.DCMotorSim;
      import org.wpilib.simulation.DriverStationSim;
      import org.wpilib.simulation.SimHooks;
      """;

  private static final String PROLOGUE =
      """
        static void start(boolean enabled) {
          HAL.initialize();
          SimHooks.pauseTiming();
          DriverStationSim.setEnabled(enabled);
          DriverStationSim.notifyNewData();
        }

        static String line(String key, double value) {
          return key + "=" + value + "\\n";
        }
      """;

  private static final String OPEN_LOOP =
      IMPORTS
          + """
      public final class Probe {
      """
          + PROLOGUE
          + """
        static TalonFX unlimited(int id, TalonFXConfiguration config) {
          config.CurrentLimits.StatorCurrentLimitEnable = false;
          config.CurrentLimits.SupplyCurrentLimitEnable = false;
          TalonFX talon = new TalonFX(id, new CANBus("rio"));
          talon.getConfigurator().apply(config);
          return talon;
        }

        public static String run() {
          start(true);
          StringBuilder out = new StringBuilder();

          TalonFXConfiguration config = new TalonFXConfiguration();
          config.Slot0.kP = 3.5;
          config.Slot0.kV = 0.12;
          config.Feedback.SensorToMechanismRatio = 5;
          TalonFX talon = new TalonFX(1, new CANBus("rio"));
          talon.getConfigurator().apply(config);
          TalonFXConfiguration read = new TalonFXConfiguration();
          talon.getConfigurator().refresh(read);
          out.append(line("readKP", read.Slot0.kP));
          out.append(line("readRatio", read.Feedback.SensorToMechanismRatio));
          TalonFXConfiguration fresh = new TalonFXConfiguration();
          new TalonFX(2, new CANBus("rio")).getConfigurator().refresh(fresh);
          out.append(line("freshRatio", fresh.Feedback.SensorToMechanismRatio));

          TalonFX duty = unlimited(3, new TalonFXConfiguration());
          duty.setControl(new DutyCycleOut(0.5));
          out.append(line("dutyVolts", duty.getSimState().getMotorVoltage()));
          out.append(line("dutySignal", duty.getDutyCycle().refresh().getValueAsDouble()));
          out.append(line("voltageSignal", duty.getMotorVoltage().refresh().getValueAsDouble()));
          out.append(line("supplySignal", duty.getSupplyVoltage().refresh().getValueAsDouble()));
          duty.setControl(new VoltageOut(-3));
          out.append(line("voltageOut", duty.getSimState().getMotorVoltage()));
          duty.setControl(new NeutralOut());
          out.append(line("neutral", duty.getSimState().getMotorVoltage()));
          duty.getSimState().setSupplyVoltage(10);
          duty.setControl(new DutyCycleOut(1.0));
          out.append(line("browned", duty.getSimState().getMotorVoltage()));

          TalonFXConfiguration invertedConfig = new TalonFXConfiguration();
          invertedConfig.MotorOutput.Inverted = InvertedValue.Clockwise_Positive;
          TalonFX inverted = unlimited(4, invertedConfig);
          inverted.setControl(new VoltageOut(3));
          out.append(line("invertedRaw", inverted.getSimState().getMotorVoltage()));
          inverted.getSimState().setRawRotorPosition(-1);
          out.append(line("invertedPosition", inverted.getPosition().refresh().getValueAsDouble()));

          TalonFX leader = unlimited(10, new TalonFXConfiguration());
          TalonFX follower = unlimited(11, new TalonFXConfiguration());
          leader.setControl(new DutyCycleOut(0.5));
          follower.setControl(new Follower(10, MotorAlignmentValue.Opposed));
          out.append(line("follower", follower.getSimState().getMotorVoltage()));

          TalonFX limited = new TalonFX(5, new CANBus("rio"));
          TalonFXConfiguration limits = new TalonFXConfiguration();
          limits.CurrentLimits.StatorCurrentLimit = 40;
          limits.CurrentLimits.StatorCurrentLimitEnable = true;
          limited.getConfigurator().apply(limits);
          limited.setControl(new VoltageOut(12));
          out.append(line("limitedStator", limited.getStatorCurrent().refresh().getValueAsDouble()));
          out.append(line("limitedVolts", limited.getSimState().getMotorVoltage()));

          TalonFX homed = new TalonFX(6, new CANBus("rio"));
          homed.getSimState().setRawRotorPosition(2);
          homed.setPosition(10);
          homed.getSimState().setRawRotorPosition(2.5);
          out.append(line("homed", homed.getPosition().refresh().getValueAsDouble()));

          DriverStationSim.setEnabled(false);
          DriverStationSim.notifyNewData();
          out.append(line("disabled", duty.getSimState().getMotorVoltage()));
          return out.toString();
        }
      }
      """;

  private static final String MOTOR_LOOP =
      """
        static final double GEAR = 10;

        static String run(String requestSetup, int steps, double[] samples) {
          start(true);
          TalonFXConfiguration config = new TalonFXConfiguration();
          configure(config);
          TalonFX talon = new TalonFX(1, new CANBus("rio"));
          talon.getConfigurator().apply(config);
          TalonFXSimState state = talon.getSimState();
          DCMotor gearbox = DCMotor.getKrakenX60Foc(1);
          DCMotorSim motor = new DCMotorSim(Models.angularPositionFromPhysicalConstants(gearbox, 0.001, GEAR), gearbox);
          StringBuilder out = new StringBuilder();
          double maxVelocity = 0;
          for (int i = 1; i <= steps; i++) {
            state.setSupplyVoltage(12);
            talon.setControl(request());
            motor.setInputVoltage(state.getMotorVoltage());
            motor.update(0.02);
            state.setRawRotorPosition(motor.getAngularPosition() / (2 * Math.PI) * GEAR);
            state.setRotorVelocity(motor.getAngularVelocity() / (2 * Math.PI) * GEAR);
            SimHooks.stepTiming(0.02);
            double position = talon.getPosition().refresh().getValueAsDouble();
            double velocity = talon.getVelocity().refresh().getValueAsDouble();
            maxVelocity = Math.max(maxVelocity, velocity);
            for (double sample : samples) {
              if (i == Math.round(sample / 0.02)) {
                out.append(line("position@" + sample, position));
                out.append(line("velocity@" + sample, velocity));
              }
            }
          }
          out.append(line("position", talon.getPosition().refresh().getValueAsDouble()));
          out.append(line("velocity", talon.getVelocity().refresh().getValueAsDouble()));
          out.append(line("maxVelocity", maxVelocity));
          out.append(line("reference", talon.getClosedLoopReference().refresh().getValueAsDouble()));
          out.append(line("error", talon.getClosedLoopError().refresh().getValueAsDouble()));
          out.append(line("volts", talon.getMotorVoltage().refresh().getValueAsDouble()));
          return out.toString();
        }
      """;

  private static final String POSITION =
      IMPORTS
          + """
      public final class Probe {
      """
          + PROLOGUE
          + MOTOR_LOOP
          + """
        static void configure(TalonFXConfiguration config) {
          config.Slot0.kP = 20;
          config.Feedback.SensorToMechanismRatio = GEAR;
        }

        static ControlRequest request() {
          return new PositionVoltage(2.0);
        }

        public static String run() {
          return run("", 100, new double[0]);
        }
      }
      """;

  private static final String VELOCITY =
      IMPORTS
          + """
      public final class Probe {
      """
          + PROLOGUE
          + MOTOR_LOOP
          + """
        static void configure(TalonFXConfiguration config) {
          config.Slot0.kP = 0.5;
          config.Slot0.kV = 1.24;
          config.Feedback.SensorToMechanismRatio = GEAR;
        }

        static ControlRequest request() {
          return new VelocityVoltage(5.0);
        }

        public static String run() {
          return run("", 100, new double[0]);
        }
      }
      """;

  private static final String MOTION_MAGIC =
      IMPORTS
          + """
      public final class Probe {
      """
          + PROLOGUE
          + MOTOR_LOOP
          + """
        static void configure(TalonFXConfiguration config) {
          config.Slot0.kP = 20;
          config.Slot0.kV = 1.2;
          config.Feedback.SensorToMechanismRatio = GEAR;
          config.MotionMagic.MotionMagicCruiseVelocity = 4;
          config.MotionMagic.MotionMagicAcceleration = 8;
        }

        static ControlRequest request() {
          return new MotionMagicVoltage(8.0);
        }

        public static String run() {
          return run("", 200, new double[] {0.25, 1.0});
        }
      }
      """;

  private static double num(String result, String key) {
    return VendorProbe.num(result, key);
  }

  private static String probe(String version, String source) throws Exception {
    String result = VendorProbe.run("com/ctre/phoenix6/wpiapi-java", version, source);
    if (result == null) {
      System.out.println("skipped: no Phoenix 6 " + version + " downloaded");
    }
    return result;
  }

  /** The JNI release and the java.lang.foreign release of the 2027 alphas. */
  private static final String[] VERSIONS = {"26.50", "26.70"};

  public static void run(Tests t) {
    for (String version : VERSIONS) {
      t.test("Phoenix 6 " + version + " TalonFX open loop requests, configs, followers and current limits", () -> {
        String r = probe(version, OPEN_LOOP);
        if (r == null) {
          return;
        }
        Tests.near(3.5, num(r, "readKP"), 1e-9, "config reads back");
        Tests.near(5, num(r, "readRatio"), 1e-9, "config reads back");
        Tests.near(1, num(r, "freshRatio"), 1e-9, "default config");
        Tests.near(6, num(r, "dutyVolts"), 1e-6, "duty cycle to volts");
        Tests.near(0.5, num(r, "dutySignal"), 1e-6, "duty signal");
        Tests.near(6, num(r, "voltageSignal"), 1e-6, "voltage signal");
        Tests.near(12, num(r, "supplySignal"), 1e-6, "supply voltage signal");
        Tests.near(-3, num(r, "voltageOut"), 1e-6, "voltage request");
        Tests.near(0, num(r, "neutral"), 1e-6, "neutral request");
        Tests.near(10, num(r, "browned"), 1e-6, "output limited to the supply voltage");
        Tests.near(-3, num(r, "invertedRaw"), 1e-6, "inverted motor drives the rotor the other way");
        Tests.near(1, num(r, "invertedPosition"), 1e-6, "inverted motor reports the position in its own direction");
        Tests.near(-6, num(r, "follower"), 1e-6, "opposed follower");
        Tests.near(40, num(r, "limitedStator"), 0.5, "stator current limit");
        Tests.check(num(r, "limitedVolts") < 2, "voltage drops to hold the current limit");
        Tests.near(10.5, num(r, "homed"), 1e-6, "setPosition survives later rotor updates");
        Tests.near(0, num(r, "disabled"), 1e-6, "no output while disabled");
      });

      t.test("Phoenix 6 " + version + " TalonFX PositionVoltage with a DCMotorSim converges", () -> {
        String r = probe(version, POSITION);
        if (r == null) {
          return;
        }
        Tests.near(2.0, num(r, "position"), 0.02, "position");
        Tests.near(0, num(r, "velocity"), 0.05, "velocity");
        Tests.near(2.0, num(r, "reference"), 1e-6, "closed loop reference");
        Tests.near(0, num(r, "error"), 0.02, "closed loop error");
      });

      t.test("Phoenix 6 " + version + " TalonFX VelocityVoltage with a DCMotorSim reaches its target", () -> {
        String r = probe(version, VELOCITY);
        if (r == null) {
          return;
        }
        Tests.near(5.0, num(r, "velocity"), 0.1, "velocity");
        Tests.near(6.0, num(r, "volts"), 0.4, "voltage holds the speed");
      });

      t.test("Phoenix 6 " + version + " TalonFX MotionMagicVoltage follows a trapezoid", () -> {
        String r = probe(version, MOTION_MAGIC);
        if (r == null) {
          return;
        }
        // 8 rot/s^2 up to 4 rot/s: 0.5 s and 1 rot, cruise, then the mirror image
        Tests.near(0.25, num(r, "position@0.25"), 0.05, "position in the ramp");
        Tests.near(2.0, num(r, "velocity@0.25"), 0.15, "velocity in the ramp");
        Tests.near(3.0, num(r, "position@1.0"), 0.15, "position while cruising");
        Tests.near(4.0, num(r, "velocity@1.0"), 0.15, "cruise velocity");
        Tests.near(4.0, num(r, "maxVelocity"), 0.2, "peak velocity");
        Tests.near(8.0, num(r, "position"), 0.03, "final position");
      });
    }
  }
}
