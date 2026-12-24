package dev.project516.frcdevwasm.shim.vendor.revrobotics.sim;

/** The built-in mechanism model of a SPARK, REVPlant. Position and velocity are at the motor shaft. */
final class Plant {
  /** REVPlant.Kind, in the order of its values. REVLib's 2027 alphas lack that class. */
  enum Kind {
    NONE,
    FLYWHEEL,
    ELEVATOR,
    ARM,
    MOTOR_SHAFT
  }

  private static final double ROTOR_INERTIA = 1e-4;
  private static final double GRAVITY = 9.81;

  Kind kind = Kind.MOTOR_SHAFT;
  double mass = 1;
  double inertia;
  double gearRatio = 1;
  double radius = 0.05;
  double length = 0.5;
  boolean limited;
  double minTravel;
  double maxTravel = 1;
  /** Opposes positive motion: a force on an elevator, a torque on anything else. */
  double load;

  // Motor constants at the shaft, SI
  private double ohms;
  private double torquePerAmp;
  private double voltsPerRadPerSec;

  /** Rotations, before the offset that setting the encoder position adds. */
  double position;

  double velocityRpm;

  void setMotor(double freeSpeedRpm, double stallTorque, double stallAmps) {
    ohms = 12 / stallAmps;
    torquePerAmp = stallTorque / stallAmps;
    voltsPerRadPerSec = 12 / radPerSec(freeSpeedRpm);
  }

  private static double radPerSec(double rpm) {
    return rpm * 2 * Math.PI / 60;
  }

  double current(double volts) {
    return (volts - voltsPerRadPerSec * radPerSec(velocityRpm)) / ohms;
  }

  /** The voltage of the same sign that keeps the motoring current within the limit. */
  double limitCurrent(double volts, double limit) {
    double emf = voltsPerRadPerSec * radPerSec(velocityRpm);
    if (volts > 0) {
      return Math.min(volts, Math.max(0, emf + limit * ohms));
    }
    return Math.max(volts, Math.min(0, emf - limit * ohms));
  }

  void step(double volts, double dt) {
    double j = ROTOR_INERTIA;
    double loadTorque = 0;
    switch (kind) {
      case NONE -> {
        position += velocityRpm / 60 * dt;
        return;
      }
      case FLYWHEEL -> {
        j += (inertia > 0 ? inertia : 0.5 * mass * radius * radius) / (gearRatio * gearRatio);
        loadTorque = load / gearRatio;
      }
      case ELEVATOR -> {
        double arm = radius / gearRatio;
        j += mass * arm * arm;
        loadTorque = (mass * GRAVITY + load) * arm;
      }
      case ARM -> {
        j += mass * length * length / 3 / (gearRatio * gearRatio);
        double angle = 2 * Math.PI * position / gearRatio;
        loadTorque = (mass * GRAVITY * length * Math.cos(angle) + load) / gearRatio;
      }
      case MOTOR_SHAFT -> loadTorque = load;
    }
    // Exact for a constant voltage and load, so a light rotor stays stable at 1 ms
    double steady = (volts - loadTorque * ohms / torquePerAmp) / voltsPerRadPerSec;
    double decay = Math.exp(-dt * torquePerAmp * voltsPerRadPerSec / (ohms * j));
    double before = radPerSec(velocityRpm);
    double after = steady + (before - steady) * decay;
    position += (before + after) / 2 * dt / (2 * Math.PI);
    velocityRpm = after * 60 / (2 * Math.PI);
    stopAtLimits();
  }

  private void stopAtLimits() {
    if (!limited || (kind != Kind.ELEVATOR && kind != Kind.ARM)) {
      return;
    }
    double perUnit = kind == Kind.ELEVATOR ? gearRatio / (2 * Math.PI * radius) : gearRatio / 360;
    double clamped = Math.max(minTravel * perUnit, Math.min(maxTravel * perUnit, position));
    if (clamped != position) {
      position = clamped;
      velocityRpm = 0;
    }
  }
}
