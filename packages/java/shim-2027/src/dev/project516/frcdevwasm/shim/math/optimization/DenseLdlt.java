package dev.project516.frcdevwasm.shim.math.optimization;

import dev.project516.frcdevwasm.shim.math.autodiff.Sparse;

/** Eigen::LDLT (diagonal pivoting, lower triangle only) on a dense row-major matrix. */
final class DenseLdlt extends Ldlt {
  private double[] lhs;
  private double[] lu;
  private int[] transpositions;

  DenseLdlt(int size, int numVars, int numEq, double gammaMin) {
    super(size, numVars, numEq, gammaMin);
  }

  @Override
  void load(Sparse lower) {
    lhs = new double[size * size];
    for (int c = 0; c < size; c++) {
      for (int i = lower.colStart[c]; i < lower.colStart[c + 1]; i++) {
        lhs[lower.rowIndex[i] * size + c] = lower.values[i];
      }
    }
  }

  @Override
  boolean factor(double delta, double gamma) {
    double[] m = lhs.clone();
    if (delta != 0.0 || gamma != 0.0) {
      for (int i = 0; i < size; i++) {
        m[i * size + i] += i < numVars ? delta : -gamma;
      }
    }
    return factorInPlace(m);
  }

  @Override
  boolean factorSemidefinite() {
    return factor(0.0, 0.0);
  }

  @Override
  double d(int i) {
    return lu[i * size + i];
  }

  /** ldlt_inplace<Lower>::unblocked from Eigen/src/Cholesky/LDLT.h. */
  private boolean factorInPlace(double[] m) {
    lu = m;
    int[] t = new int[size];
    transpositions = t;
    boolean ok = true;
    if (size <= 1) {
      if (size == 1) {
        t[0] = 0;
      }
      return ok;
    }
    boolean foundZeroPivot = false;
    double[] temp = new double[size];
    for (int k = 0; k < size; k++) {
      int big = k;
      double bigAbs = Math.abs(m[k * size + k]);
      for (int i = k + 1; i < size; i++) {
        double v = Math.abs(m[i * size + i]);
        if (v > bigAbs) {
          bigAbs = v;
          big = i;
        }
      }
      t[k] = big;
      if (k != big) {
        for (int j = 0; j < k; j++) {
          swap(m, k * size + j, big * size + j);
        }
        for (int i = big + 1; i < size; i++) {
          swap(m, i * size + k, i * size + big);
        }
        swap(m, k * size + k, big * size + big);
        for (int i = k + 1; i < big; i++) {
          double tmp = m[i * size + k];
          m[i * size + k] = m[big * size + i];
          m[big * size + i] = tmp;
        }
      }
      int rs = size - k - 1;
      if (k > 0) {
        for (int j = 0; j < k; j++) {
          temp[j] = m[j * size + j] * m[k * size + j];
        }
        double sum = 0.0;
        for (int j = 0; j < k; j++) {
          sum += m[k * size + j] * temp[j];
        }
        m[k * size + k] -= sum;
        for (int i = k + 1; i < size; i++) {
          double s = 0.0;
          for (int j = 0; j < k; j++) {
            s += m[i * size + j] * temp[j];
          }
          m[i * size + k] -= s;
        }
      }
      double akk = m[k * size + k];
      boolean valid = Math.abs(akk) > 0.0;
      if (k == 0 && !valid) {
        for (int j = 0; j < size; j++) {
          t[j] = j;
          for (int i = j + 1; i < size; i++) {
            ok &= m[i * size + j] == 0.0;
          }
        }
        return ok;
      }
      if (rs > 0 && valid) {
        for (int i = k + 1; i < size; i++) {
          m[i * size + k] /= akk;
        }
      } else if (rs > 0) {
        for (int i = k + 1; i < size; i++) {
          ok &= m[i * size + k] == 0.0;
        }
      }
      if (foundZeroPivot && valid) {
        ok = false;
      } else if (!valid) {
        foundZeroPivot = true;
      }
    }
    return ok;
  }

  private static void swap(double[] m, int a, int b) {
    double t = m[a];
    m[a] = m[b];
    m[b] = t;
  }

  @Override
  double[] solve(double[] b) {
    double[] x = b.clone();
    for (int k = 0; k < size; k++) {
      swap(x, k, transpositions[k]);
    }
    for (int i = 0; i < size; i++) {
      double s = x[i];
      for (int j = 0; j < i; j++) {
        s -= lu[i * size + j] * x[j];
      }
      x[i] = s;
    }
    for (int i = 0; i < size; i++) {
      double d = lu[i * size + i];
      x[i] = Math.abs(d) > Double.MIN_NORMAL ? x[i] / d : 0.0;
    }
    for (int i = size - 1; i >= 0; i--) {
      double s = x[i];
      for (int j = i + 1; j < size; j++) {
        s -= lu[j * size + i] * x[j];
      }
      x[i] = s;
    }
    for (int k = size - 1; k >= 0; k--) {
      swap(x, k, transpositions[k]);
    }
    return x;
  }
}
