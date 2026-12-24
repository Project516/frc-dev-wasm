package dev.project516.frcdevwasm.test;

import static dev.project516.frcdevwasm.test.VendorProbe.num;

/**
 * REVLib on the shim, with time paused and stepped. The expected numbers are what the same calls
 * give on REVLib 2027.0.0-beta-1's own desktop simulator, unless a comment says otherwise.
 */
public final class RevLibSimTest {
  private RevLibSimTest() {}

  private static final String PROLOGUE =
      """
      package probe;

      import static org.wpilib.units.Units.*;

      import com.revrobotics.*;
      import com.revrobotics.PersistMode;
      import com.revrobotics.ResetMode;
      import com.revrobotics.encoder.SplineEncoder;
      import com.revrobotics.servohub.*;
      import com.revrobotics.sim.*;
      import com.revrobotics.spark.*;
      import com.revrobotics.spark.SparkLowLevel.ControlType;
      import com.revrobotics.spark.SparkLowLevel.MotorType;
      import com.revrobotics.spark.config.*;
      import org.wpilib.hardware.bus.CANPort;
      import org.wpilib.hardware.hal.HAL;
      import org.wpilib.math.system.DCMotor;
      import org.wpilib.simulation.DriverStationSim;
      import org.wpilib.simulation.SimHooks;

      public final class Probe {
        static final StringBuilder out = new StringBuilder();
        static final CANPort BUS = CANPort.values()[0];
        static int nextId = 1;

        static void line(String key, Object value) {
          out.append(key).append('=').append(value).append('\\n');
        }

        static void enable(boolean enabled) {
          DriverStationSim.setEnabled(enabled);
          DriverStationSim.notifyNewData();
        }

        static SparkMax motor(SparkMaxConfig config) {
          SparkMax motor = new SparkMax(BUS, nextId++, MotorType.kBrushless);
          motor.configure(config, ResetMode.kResetSafeParameters, PersistMode.kNoPersistParameters);
          return motor;
        }

        static SparkSim sim(SparkMax motor, REVPlant plant) {
          SparkSim sim = new SparkSim(motor, DCMotor.getNeo(1));
          sim.setPlant(plant);
          return sim;
        }

        static double output(SparkBase motor, double after) {
          SimHooks.stepTiming(after);
          return motor.getAppliedOutput().get();
        }
      """;

  private static final String CONTROL =
      PROLOGUE
          + """
        public static String run() {
          HAL.initialize();
          SimHooks.pauseTiming();
          enable(true);

          SparkMaxConfig config = new SparkMaxConfig();
          config.inverted(true).smartCurrentLimit(40);
          config.closedLoop.p(0.4).outputRange(-0.8, 0.9);
          SparkMax first = motor(config);
          line("p", first.configAccessor.closedLoop.getP());
          line("max", first.configAccessor.closedLoop.getMaxOutput());
          line("inverted", first.configAccessor.getInverted());
          first.configure(new SparkMaxConfig(), ResetMode.kResetSafeParameters, PersistMode.kNoPersistParameters);
          line("pAfterReset", first.configAccessor.closedLoop.getP());
          try {
            new SparkMax(BUS, first.getDeviceId(), MotorType.kBrushless);
          } catch (IllegalStateException e) {
            line("duplicate", "refused");
          }

          first.setThrottle(0.5);
          SimHooks.stepTiming(1);
          line("freeSpeed", first.getEncoder().getVelocity().get());
          enable(false);
          line("disabled", output(first, 0.02));
          enable(true);
          line("enabledAgain", output(first, 0.02));

          SparkMaxConfig follow = new SparkMaxConfig();
          follow.follow(first, true);
          SparkMax follower = motor(follow);
          line("follower", output(follower, 0.05));
          line("isFollower", follower.isFollower().get());
          follower.configure(new SparkMaxConfig(), ResetMode.kResetSafeParameters, PersistMode.kNoPersistParameters);
          line("unfollowed", output(follower, 0.05));
          follower.configure(follow, ResetMode.kResetSafeParameters, PersistMode.kNoPersistParameters);
          SimHooks.stepTiming(0.05);
          follower.pauseFollowerMode();
          follower.setThrottle(0.1);
          line("pausedCommand", output(follower, 0.05));
          follower.resumeFollowerMode();
          SimHooks.stepTiming(0.05);
          follower.configure(new SparkMaxConfig(), ResetMode.kResetSafeParameters, PersistMode.kNoPersistParameters);
          follower.setThrottle(0.2);
          line("unfollowedCommand", output(follower, 0.05));
          first.close();

          config = new SparkMaxConfig();
          config.closedLoop.p(0.05).i(0.0001);
          SparkMax held = motor(config);
          sim(held, REVPlant.none());
          held.getEncoder().setPosition(1);
          held.getClosedLoopController().setSetpoint(3, ControlType.kPosition);
          line("pi", output(held, 0.1));

          config = new SparkMaxConfig();
          config.voltageCompensation(10).closedLoop.p(0.1);
          SparkMax compensated = motor(config);
          sim(compensated, REVPlant.none());
          compensated.setThrottle(0.5);
          line("compensated", output(compensated, 0.05));

          config = new SparkMaxConfig();
          config.closedLoop.p(0.4).maxMotion.cruiseVelocity(1000).maxAcceleration(4000).allowedProfileError(5);
          SparkMax profiled = motor(config);
          sim(profiled, REVPlant.flywheel(KilogramSquareMeters.of(0.0005), 1));
          var loop = profiled.getClosedLoopController();
          loop.setSetpoint(10, ControlType.kMAXMotionPositionControl);
          SimHooks.stepTiming(0.3);
          line("profilePosition", loop.getMAXMotionSetpointPosition().get());
          line("profileVelocity", loop.getMAXMotionSetpointVelocity().get());
          line("profiledPosition", profiled.getEncoder().getPosition().get());
          SimHooks.stepTiming(2);
          line("profileEnd", profiled.getEncoder().getPosition().get());

          config.closedLoop.p(2);
          SparkMax trimmed = motor(config);
          sim(trimmed, REVPlant.flywheel(KilogramSquareMeters.of(0.0005), 1));
          for (int i = 0; i < 50; i++) {
            trimmed.getClosedLoopController().setSetpoint(10 + 0.02 * i, ControlType.kMAXMotionPositionControl);
            SimHooks.stepTiming(0.02);
          }
          line("trimmedPosition", trimmed.getEncoder().getPosition().get());

          config = new SparkMaxConfig();
          config.softLimit.forwardSoftLimit(3).forwardSoftLimitEnabled(true);
          SparkMax limited = motor(config);
          limited.setThrottle(0.2);
          line("softLimited", output(limited, 0.4));
          line("softReached", limited.getForwardSoftLimit().isReached().get());
          limited.setThrottle(-0.2);
          line("softReverse", output(limited, 0.02));
          SparkSim limitedSim = new SparkSim(limited, DCMotor.getNeo(1));
          limitedSim.getReverseLimitSwitchSim().setPressed(true);
          line("hardLimited", output(limited, 0.02));
          line("pressed", limited.getReverseLimitSwitch().isPressed().get());
          return out.toString();
        }
      }
      """;

  private static final String SIMULATION =
      PROLOGUE
          + """
        public static String run() {
          HAL.initialize();
          SimHooks.pauseTiming();
          enable(true);

          SparkMax driven = motor(new SparkMaxConfig());
          SparkSim sim = new SparkSim(driven, DCMotor.getNeo(1));
          driven.setThrottle(0.5);
          for (int i = 0; i < 3; i++) {
            line("volts", sim.iterate(RPM.of(600)).in(Volts));
            SimHooks.stepTiming(0.02);
          }
          line("iteratedPosition", driven.getEncoder().getPosition().get());
          line("iteratedCurrent", driven.getOutputCurrent().get());
          line("batteryCurrent", REVSim.battery().getTotalCurrent().in(Amps));
          driven.close();

          SparkMax elevator = motor(new SparkMaxConfig());
          sim(elevator, REVPlant.elevator(Kilograms.of(5), Meters.of(0.02), 10, Meters.of(0), Meters.of(1)));
          elevator.setThrottle(0.5);
          SimHooks.stepTiming(0.5);
          line("liftSpeed", elevator.getEncoder().getVelocity().get());
          line("liftCurrent", elevator.getOutputCurrent().get());
          SimHooks.stepTiming(2);
          line("top", elevator.getEncoder().getPosition().get());
          elevator.close();

          SparkMax arm = motor(new SparkMaxConfig());
          sim(arm, REVPlant.arm(Kilograms.of(4), Meters.of(0.5), 50, Degrees.of(-30), Degrees.of(60)));
          arm.setThrottle(0.1);
          SimHooks.stepTiming(3);
          line("armStop", arm.getEncoder().getPosition().get());
          arm.close();

          SparkMaxConfig config = new SparkMaxConfig();
          config.absoluteEncoder.zeroOffset(0.1);
          config.closedLoop.p(1).feedbackSensor(FeedbackSensor.kAbsoluteEncoder);
          SparkMax azimuth = motor(config);
          sim = sim(azimuth, REVPlant.none());
          sim.getAbsoluteEncoderSim().setPosition(0.4);
          azimuth.getClosedLoopController().setSetpoint(0.5, ControlType.kPosition);
          line("absoluteLoop", output(azimuth, 0.05));
          line("absolute", azimuth.getAbsoluteEncoder().getPosition().get());
          sim.setSensorLinks(
              SensorLink.whenAbove(SensorLink.Source.kBusVoltage, SensorLink.Target.kForwardLimit, 5));
          SimHooks.stepTiming(0.002);
          line("linked", azimuth.getForwardLimitSwitch().isPressed().get());
          line("state", sim.getState().follower());
          azimuth.getEncoder().setPosition(10);
          sim.getRelativeEncoderSim().setPosition(3);
          line("simMoved", azimuth.getEncoder().getPosition().get());
          azimuth.close();

          ServoHub hub = new ServoHub(BUS, 40);
          ServoChannel channel = hub.getServoChannel(ServoChannel.ChannelId.kChannelId2);
          channel.setPowered(true);
          channel.setEnabled(true);
          channel.setPulseWidth(1600);
          line("pulse", channel.getPulseWidth().get());
          line("servoFault", hub.hasActiveFault().get());
          SplineEncoder spline = new SplineEncoder(BUS, 41);
          spline.setPosition(4);
          line("spline", spline.getPosition().get());
          A301 a301 = new A301(BUS, 42);
          a301.setThrottle(0.5);
          line("a301", a301.getEncoderVelocity().get());
          return out.toString();
        }
      }
      """;

  private static String probe(String source) throws Exception {
    String result = VendorProbe.run("com/revrobotics/frc/REVLib-java", "2027.0.0-beta", source);
    if (result == null) {
      System.out.println("skipped: REVLib was not downloaded");
    }
    return result;
  }

  public static void run(Tests t) {
    t.test("REVLib SPARK firmware runs configs, followers, closed loops and limits", () -> {
      String r = probe(CONTROL);
      if (r == null) {
        return;
      }
      VendorProbe.expectLines(
          r, "inverted=true", "pAfterReset=0.0", "duplicate=refused", "disabled=0.0", "isFollower=true",
          "unfollowed=0.0", "softLimited=0.0", "softReached=true", "hardLimited=0.0", "pressed=true");
      Tests.near(0.4, num(r, "p"), 1e-6, "kP reads back");
      Tests.near(0.9, num(r, "max"), 1e-6, "output range reads back");
      Tests.near(2838, num(r, "freeSpeed"), 5, "half output spins a NEO at half its free speed");
      Tests.near(0.5, num(r, "enabledAgain"), 1e-3, "the setpoint survives a disable");
      Tests.near(0.5, num(r, "follower"), 1e-3, "an inverted follower reports the leader's output");
      Tests.near(0.1, num(r, "pausedCommand"), 1e-3, "a command right after pausing follower mode");
      Tests.near(0.2, num(r, "unfollowedCommand"), 1e-3, "a command right after a config without a leader");
      Tests.near(0.119, num(r, "pi"), 2e-3, "the I term counts in milliseconds");
      Tests.near(0.4168, num(r, "compensated"), 1e-3, "voltage compensation");
      // REV's status frame is 10 ms older, and reads 2.75
      Tests.near(2.9167, num(r, "profilePosition"), 1e-3, "MAXMotion position");
      Tests.near(1000, num(r, "profileVelocity"), 1e-3, "MAXMotion cruise velocity");
      Tests.near(2.07, num(r, "profiledPosition"), 0.15, "the mechanism follows the profile");
      Tests.near(10, num(r, "profileEnd"), 0.05, "MAXMotion reaches its goal");
      Tests.near(4.73, num(r, "trimmedPosition"), 0.5, "MAXMotion moves while its goal keeps changing");
      Tests.near(-0.2, num(r, "softReverse"), 1e-3, "a soft limit lets the motor back out");
    });

    t.test("REVLib simulation API drives plants, sensors and the battery", () -> {
      String r = probe(SIMULATION);
      if (r == null) {
        return;
      }
      VendorProbe.expectLines(
          r, "volts=0.0", "linked=true", "state=false", "simMoved=3.0", "pulse=1600", "servoFault=false", "spline=4.0", "a301=0.0");
      Tests.check(r.contains("volts=5.80"), "iterate returns the voltage under load in:\n" + r);
      Tests.near(0.6, num(r, "iteratedPosition"), 1e-3, "iterate integrates the position");
      Tests.near(39.67, num(r, "iteratedCurrent"), 0.05, "motor current");
      Tests.near(19.83, num(r, "batteryCurrent"), 0.05, "battery current");
      Tests.near(2614.7, num(r, "liftSpeed"), 3, "elevator speed against gravity");
      Tests.near(3.96, num(r, "liftCurrent"), 0.05, "elevator holding current");
      Tests.near(79.58, num(r, "top"), 0.01, "the elevator stops at its limit");
      Tests.near(-4.1667, num(r, "armStop"), 1e-3, "too little output leaves the arm on its stop");
      Tests.near(0.3, num(r, "absolute"), 1e-4, "absolute encoder offset");
      Tests.near(0.2, num(r, "absoluteLoop"), 1e-3, "closed loop on the absolute encoder");
    });
  }
}
