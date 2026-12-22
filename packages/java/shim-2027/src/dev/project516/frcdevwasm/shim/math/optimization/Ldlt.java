package dev.project516.frcdevwasm.shim.math.optimization;

import dev.project516.frcdevwasm.shim.math.autodiff.Sparse;

/**
 * Sleipnir's RegularizedLDLT: factors the lower triangle of a symmetric matrix and adds
 * [δI, 0; 0, −γI] until the inertia is right. Matrices under 25% filled are factored sparse.
 */
abstract class Ldlt {
  final int size;
  final int numVars;
  private final int numEq;
  private final double gammaMin;
  private boolean ok = true;
  private double prevDelta;

  Ldlt(int size, int numVars, int numEq, double gammaMin) {
    this.size = size;
    this.numVars = numVars;
    this.numEq = numEq;
    this.gammaMin = gammaMin;
  }

  /** A solver for matrices whose lower triangle has that many nonzeros, all with the same pattern. */
  static Ldlt create(int nonZeros, int numVars, int numEq, double gammaMin) {
    int size = numVars + numEq;
    return nonZeros < 0.25 * size * size
        ? new SparseLdlt(size, numVars, numEq, gammaMin)
        : new DenseLdlt(size, numVars, numEq, gammaMin);
  }

  /** Solves a positive semidefinite system without regularizing it. Dependent rows need the pivoting of the dense solver. */
  static double[] solveSemidefinite(Sparse lower, double[] b) {
    Ldlt solver = create(lower.nonZeros(), lower.cols, 0, 0.0);
    solver.load(lower);
    boolean factored = solver.factor(0.0, 0.0);
    if (solver instanceof SparseLdlt sparse && !(factored && sparse.accurate())) {
      solver = new DenseLdlt(lower.cols, lower.cols, 0, 0.0);
      solver.load(lower);
      solver.factor(0.0, 0.0);
    }
    return solver.solve(b);
  }

  /** Takes the matrix that the next factorizations are of. */
  abstract void load(Sparse lower);

  /** Factors the loaded matrix plus [δI, 0; 0, −γI]; false if a zero pivot stops it. */
  abstract boolean factor(double delta, double gamma);

  /** An element of D. */
  abstract double d(int i);

  /** Solves with D's pseudo-inverse, as Eigen does. */
  abstract double[] solve(double[] b);

  boolean success() {
    return ok;
  }

  Ldlt compute(Sparse lower) {
    load(lower);
    ok = factor(0.0, 0.0);
    if (ok && idealInertia() && minAbsD() >= 1e-4) {
      prevDelta = 0.0;
      return this;
    }
    double delta = prevDelta == 0.0 ? 1e-4 : Vec.max(prevDelta / 2.0, Vec.EPSILON);
    double gamma = gammaMin;
    while (true) {
      ok = factor(delta, gamma);
      if (ok) {
        int[] inertia = inertia();
        if (inertia[0] == numVars && inertia[1] == numEq && inertia[2] == 0) {
          prevDelta = delta;
          return this;
        } else if (inertia[2] > 0) {
          if (gamma == 0.0) {
            gamma = 1e-10;
          } else {
            delta *= 10.0;
            gamma *= 10.0;
          }
        } else if (inertia[1] > numEq) {
          delta *= 10.0;
        } else if (inertia[0] > numVars) {
          gamma = gamma == 0.0 ? 1e-10 : gamma * 10.0;
        }
      } else {
        delta *= 10.0;
        gamma = gamma == 0.0 ? 1e-10 : gamma * 10.0;
      }
      if (delta > 1e20 || gamma > 1e20) {
        ok = false;
        prevDelta = delta;
        return this;
      }
    }
  }

  private boolean idealInertia() {
    int[] i = inertia();
    return i[0] == numVars && i[1] == numEq && i[2] == 0;
  }

  private double minAbsD() {
    double m = Double.POSITIVE_INFINITY;
    for (int i = 0; i < size; i++) {
      m = Math.min(m, Math.abs(d(i)));
    }
    return m;
  }

  /** {positive, negative, zero} counts of D. */
  private int[] inertia() {
    int[] out = new int[3];
    for (int i = 0; i < size; i++) {
      double d = d(i);
      if (d > Vec.EPSILON) {
        out[0]++;
      } else if (d < -Vec.EPSILON) {
        out[1]++;
      } else {
        out[2]++;
      }
    }
    return out;
  }
}
