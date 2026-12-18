package dev.project516.frcdevwasm.shim.math.jni;

/** Row-major dense real linear algebra following the Eigen routines wpimath relies on. */
final class Dense {
  static final double EPS = 2.220446049250313e-16;
  static final double MIN = Double.MIN_NORMAL;

  private Dense() {}

  static double[] mul(double[] a, double[] b, int n, int k, int m) {
    double[] c = new double[n * m];
    for (int i = 0; i < n; i++) {
      int co = i * m;
      for (int p = 0; p < k; p++) {
        double v = a[i * k + p];
        int bo = p * m;
        for (int j = 0; j < m; j++) {
          c[co + j] += v * b[bo + j];
        }
      }
    }
    return c;
  }

  static double[] transpose(double[] a, int rows, int cols) {
    double[] t = new double[a.length];
    for (int i = 0; i < rows; i++) {
      for (int j = 0; j < cols; j++) {
        t[j * rows + i] = a[i * cols + j];
      }
    }
    return t;
  }

  static double[] identity(int n) {
    double[] a = new double[n * n];
    for (int i = 0; i < n; i++) {
      a[i * n + i] = 1.0;
    }
    return a;
  }

  /** LU with partial pivoting. */
  static final class Lu {
    final int n;
    final double[] lu;
    final int[] piv;

    Lu(double[] a, int n) {
      this.n = n;
      lu = a.clone();
      piv = new int[n];
      for (int k = 0; k < n; k++) {
        int p = k;
        double big = Math.abs(lu[k * n + k]);
        for (int i = k + 1; i < n; i++) {
          double v = Math.abs(lu[i * n + k]);
          if (v > big) {
            big = v;
            p = i;
          }
        }
        piv[k] = p;
        if (big != 0.0) {
          if (p != k) {
            swapRows(lu, n, k, p);
          }
          double d = lu[k * n + k];
          for (int i = k + 1; i < n; i++) {
            lu[i * n + k] /= d;
          }
        }
        for (int i = k + 1; i < n; i++) {
          double l = lu[i * n + k];
          int io = i * n;
          int ko = k * n;
          for (int j = k + 1; j < n; j++) {
            lu[io + j] -= l * lu[ko + j];
          }
        }
      }
    }

    /** Solves A X = B in place; b is n x m. */
    void solve(double[] b, int m) {
      for (int k = 0; k < n; k++) {
        if (piv[k] != k) {
          swapRows(b, m, k, piv[k]);
        }
      }
      for (int i = 0; i < n; i++) {
        for (int k = 0; k < i; k++) {
          double l = lu[i * n + k];
          for (int j = 0; j < m; j++) {
            b[i * m + j] -= l * b[k * m + j];
          }
        }
      }
      for (int i = n - 1; i >= 0; i--) {
        for (int k = i + 1; k < n; k++) {
          double u = lu[i * n + k];
          for (int j = 0; j < m; j++) {
            b[i * m + j] -= u * b[k * m + j];
          }
        }
        double d = lu[i * n + i];
        for (int j = 0; j < m; j++) {
          b[i * m + j] /= d;
        }
      }
    }

    double[] inverse() {
      double[] x = identity(n);
      solve(x, n);
      return x;
    }
  }

  static void swapRows(double[] a, int cols, int r1, int r2) {
    for (int j = 0; j < cols; j++) {
      double t = a[r1 * cols + j];
      a[r1 * cols + j] = a[r2 * cols + j];
      a[r2 * cols + j] = t;
    }
  }

  static void zeroBelowSubdiagonal(double[] h, int n) {
    for (int i = 2; i < n; i++) {
      for (int j = 0; j < i - 1; j++) {
        h[i * n + j] = 0.0;
      }
    }
  }

  /**
   * In-place Householder reduction to Hessenberg form. Essential parts stay below the
   * subdiagonal, tau holds the n - 1 coefficients.
   */
  static void hessenberg(double[] a, int n, double[] tau) {
    double[] tmp = new double[n];
    double[] ess = new double[n];
    for (int i = 0; i < n - 1; i++) {
      int rem = n - i - 1;
      double c0 = a[(i + 1) * n + i];
      double tailSq = 0.0;
      for (int r = i + 2; r < n; r++) {
        tailSq += a[r * n + i] * a[r * n + i];
      }
      double h;
      double beta;
      if (tailSq <= MIN) {
        h = 0.0;
        beta = c0;
        for (int r = i + 2; r < n; r++) {
          a[r * n + i] = 0.0;
        }
      } else {
        beta = Math.sqrt(c0 * c0 + tailSq);
        if (c0 >= 0.0) {
          beta = -beta;
        }
        double den = c0 - beta;
        for (int r = i + 2; r < n; r++) {
          a[r * n + i] /= den;
        }
        h = (beta - c0) / beta;
      }
      a[(i + 1) * n + i] = beta;
      tau[i] = h;
      for (int r = 0; r < rem - 1; r++) {
        ess[r] = a[(i + 2 + r) * n + i];
      }
      houseLeft(a, n, i + 1, i + 1, rem, rem, ess, h, tmp);
      houseRight(a, n, 0, i + 1, n, rem, ess, h);
    }
  }

  /** Q of the Hessenberg decomposition, n x n. */
  static double[] hessenbergQ(double[] packed, int n, double[] tau) {
    double[] q = identity(n);
    double[] tmp = new double[n];
    double[] ess = new double[n];
    for (int k = n - 2; k >= 0; k--) {
      int corner = n - k - 1;
      for (int r = 0; r < corner - 1; r++) {
        ess[r] = packed[(k + 2 + r) * n + k];
      }
      houseLeft(q, n, k + 1, k + 1, corner, corner, ess, tau[k], tmp);
    }
    return q;
  }

  /** Applies H = I - tau v v^T, v = [1, ess], to the block from the left. */
  static void houseLeft(
      double[] m, int ld, int r0, int c0, int nr, int nc, double[] ess, double tau, double[] tmp) {
    if (nr == 1) {
      double f = 1.0 - tau;
      for (int j = 0; j < nc; j++) {
        m[r0 * ld + c0 + j] *= f;
      }
      return;
    }
    if (tau == 0.0) {
      return;
    }
    for (int j = 0; j < nc; j++) {
      tmp[j] = 0.0;
    }
    for (int r = 1; r < nr; r++) {
      double e = ess[r - 1];
      int base = (r0 + r) * ld + c0;
      for (int j = 0; j < nc; j++) {
        tmp[j] += e * m[base + j];
      }
    }
    int b0 = r0 * ld + c0;
    for (int j = 0; j < nc; j++) {
      tmp[j] += m[b0 + j];
      m[b0 + j] -= tau * tmp[j];
    }
    for (int r = 1; r < nr; r++) {
      double te = tau * ess[r - 1];
      int base = (r0 + r) * ld + c0;
      for (int j = 0; j < nc; j++) {
        m[base + j] -= te * tmp[j];
      }
    }
  }

  /** Applies H = I - tau v v^T, v = [1, ess], to the block from the right. */
  static void houseRight(
      double[] m, int ld, int r0, int c0, int nr, int nc, double[] ess, double tau) {
    if (nc == 1) {
      double f = 1.0 - tau;
      for (int i = 0; i < nr; i++) {
        m[(r0 + i) * ld + c0] *= f;
      }
      return;
    }
    if (tau == 0.0) {
      return;
    }
    for (int i = 0; i < nr; i++) {
      int base = (r0 + i) * ld + c0;
      double s = 0.0;
      for (int c = 1; c < nc; c++) {
        s += m[base + c] * ess[c - 1];
      }
      double t = s + m[base];
      m[base] -= tau * t;
      double tt = tau * t;
      for (int c = 1; c < nc; c++) {
        m[base + c] -= tt * ess[c - 1];
      }
    }
  }

}
