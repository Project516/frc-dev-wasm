package dev.project516.frcdevwasm.shim.math.jni;

/** Row-major dense complex routines (separate re and im arrays) following Eigen. */
final class CDense {
  private static final double EPS = Dense.EPS;

  private CDense() {}

  /** In-plane rotation: x' = c x + conj(s) y, y' = -s x + conj(c) y over strided entries. */
  static void rotate(
      double[] re,
      double[] im,
      int xs,
      int ys,
      int stride,
      int count,
      double cr,
      double ci,
      double sr,
      double si) {
    for (int t = 0; t < count; t++) {
      int xi = xs + t * stride;
      int yi = ys + t * stride;
      double xr = re[xi];
      double xm = im[xi];
      double yr = re[yi];
      double ym = im[yi];
      re[xi] = (cr * xr - ci * xm) + (sr * yr + si * ym);
      im[xi] = (cr * xm + ci * xr) + (sr * ym - si * yr);
      re[yi] = -(sr * xr - si * xm) + (cr * yr + ci * ym);
      im[yi] = -(sr * xm + si * xr) + (cr * ym - ci * yr);
    }
  }

  /** Complex Givens rotation, returns {cr, ci, sr, si, rr, ri}. */
  static double[] givens(Cx p, Cx q) {
    Cx c;
    Cx s;
    Cx r;
    if (q.isZero()) {
      c = Cx.real(p.re() < 0 ? -1.0 : 1.0);
      s = Cx.ZERO;
      r = c.times(p);
    } else if (p.isZero()) {
      c = Cx.ZERO;
      s = q.neg().div(q.abs());
      r = Cx.real(q.abs());
    } else {
      double p1 = p.norm1();
      double q1 = q.norm1();
      if (p1 >= q1) {
        Cx ps = p.div(p1);
        double p2 = ps.abs2();
        Cx qs = q.div(p1);
        double q2 = qs.abs2();
        double u = Math.sqrt(1.0 + q2 / p2);
        if (p.re() < 0.0) {
          u = -u;
        }
        c = Cx.real(1.0 / u);
        s = qs.neg().times(ps.conj()).times(c.re() / p2);
        r = p.times(u);
      } else {
        Cx ps = p.div(q1);
        double p2 = ps.abs2();
        Cx qs = q.div(q1);
        double q2 = qs.abs2();
        double u = q1 * Math.sqrt(p2 + q2);
        if (p.re() < 0.0) {
          u = -u;
        }
        double pa = p.abs();
        ps = p.div(pa);
        c = Cx.real(pa / u);
        s = ps.conj().neg().times(q.div(u));
        r = ps.times(u);
      }
    }
    return new double[] {c.re(), c.im(), s.re(), s.im(), r.re(), r.im()};
  }

  /** Complex Schur decomposition A = U T U^H of a real matrix, as Eigen's ComplexSchur. */
  static final class Schur {
    final int n;
    final double[] tr;
    final double[] ti;
    final double[] ur;
    final double[] ui;

    Schur(double[] a, int n) {
      this.n = n;
      double[] h = a.clone();
      double[] tau = new double[n - 1];
      Dense.hessenberg(h, n, tau);
      ur = Dense.hessenbergQ(h, n, tau);
      Dense.zeroBelowSubdiagonal(h, n);
      tr = h;
      ti = new double[n * n];
      ui = new double[n * n];
      reduce();
    }

    private Cx t(int i, int j) {
      return new Cx(tr[i * n + j], ti[i * n + j]);
    }

    private boolean negligible(int i) {
      double d = t(i, i).norm1() + t(i + 1, i + 1).norm1();
      double sd = t(i + 1, i).norm1();
      if (sd <= d * EPS) {
        tr[(i + 1) * n + i] = 0.0;
        ti[(i + 1) * n + i] = 0.0;
        return true;
      }
      return false;
    }

    private Cx shift(int iu, int iter) {
      if ((iter == 10 || iter == 20) && iu > 1) {
        return Cx.real(Math.abs(tr[iu * n + iu - 1]) + Math.abs(tr[(iu - 1) * n + iu - 2]));
      }
      Cx t00 = t(iu - 1, iu - 1);
      Cx t01 = t(iu - 1, iu);
      Cx t10 = t(iu, iu - 1);
      Cx t11 = t(iu, iu);
      double normt = t00.abs() + t01.abs() + t10.abs() + t11.abs();
      t00 = t00.div(normt);
      t01 = t01.div(normt);
      t10 = t10.div(normt);
      t11 = t11.div(normt);
      Cx b = t01.times(t10);
      Cx c = t00.minus(t11);
      Cx disc = c.times(c).plus(b.times(4.0)).sqrt();
      Cx det = t00.times(t11).minus(b);
      Cx trace = t00.plus(t11);
      Cx e1 = trace.plus(disc).div(2.0);
      Cx e2 = trace.minus(disc).div(2.0);
      double n1 = e1.norm1();
      double n2 = e2.norm1();
      if (n1 > n2) {
        e2 = det.div(e1);
      } else if (n2 != 0.0) {
        e1 = det.div(e2);
      }
      if (e1.minus(t11).norm1() < e2.minus(t11).norm1()) {
        return e1.times(normt);
      }
      return e2.times(normt);
    }

    private void apply(int p, int q, int rowEnd, int colStart, double[] g) {
      double cr = g[0];
      double ci = g[1];
      double sr = g[2];
      double si = g[3];
      rotate(tr, ti, p * n + colStart, q * n + colStart, 1, n - colStart, cr, -ci, -sr, -si);
      rotate(tr, ti, p, q, n, rowEnd, cr, ci, -sr, si);
      rotate(ur, ui, p, q, n, n, cr, ci, -sr, si);
    }

    private void reduce() {
      int maxIters = 30 * n;
      int iu = n - 1;
      int iter = 0;
      int total = 0;
      while (true) {
        while (iu > 0) {
          if (!negligible(iu - 1)) {
            break;
          }
          iter = 0;
          --iu;
        }
        if (iu == 0) {
          break;
        }
        iter++;
        total++;
        if (total > maxIters) {
          break;
        }
        int il = iu - 1;
        while (il > 0 && !negligible(il - 1)) {
          --il;
        }
        Cx s = shift(iu, iter);
        double[] g = givens(t(il, il).minus(s), t(il + 1, il));
        apply(il, il + 1, Math.min(il + 2, iu) + 1, il, g);
        for (int i = il + 1; i < iu; i++) {
          g = givens(t(i, i - 1), t(i + 1, i - 1));
          tr[i * n + i - 1] = g[4];
          ti[i * n + i - 1] = g[5];
          tr[(i + 1) * n + i - 1] = 0.0;
          ti[(i + 1) * n + i - 1] = 0.0;
          apply(i, i + 1, Math.min(i + 2, iu) + 1, i, g);
        }
      }
    }
  }
}
