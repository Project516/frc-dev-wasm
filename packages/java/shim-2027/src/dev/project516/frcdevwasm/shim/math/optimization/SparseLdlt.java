package dev.project516.frcdevwasm.shim.math.optimization;

import dev.project516.frcdevwasm.shim.math.autodiff.Sparse;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.TreeSet;

/**
 * Eigen::SimplicialLDLT: a fill-reducing ordering and symbolic analysis of the first matrix, then an
 * up-looking LDLᵀ of each one. There is no numerical pivoting.
 */
final class SparseLdlt extends Ldlt {
  /** Original index of each pivot, and the pivot of each original index. */
  private int[] perm;

  private int[] pivotOf;

  /** The permuted upper triangle by columns, with where each value is in the matrix. */
  private int[] upStart;

  private int[] upRow;
  private int[] source;

  /** The elimination tree, and L by columns. */
  private int[] parent;

  private int[] lStart;
  private int[] lCount;
  private int[] lRow;
  private double[] lValue;
  private double[] diagonal;
  private double[] values;

  /** The smallest part of a pivot that its elimination left. */
  private double accuracy;

  SparseLdlt(int size, int numVars, int numEq, double gammaMin) {
    super(size, numVars, numEq, gammaMin);
  }

  @Override
  void load(Sparse lower) {
    if (perm == null) {
      analyze(lower);
    }
    values = lower.values;
  }

  private void analyze(Sparse a) {
    perm = minimumDegree(a, true);
    if (perm == null) {
      perm = minimumDegree(a, false);
    }
    pivotOf = new int[size];
    for (int k = 0; k < size; k++) {
      pivotOf[perm[k]] = k;
    }
    upStart = new int[size + 1];
    for (int c = 0; c < size; c++) {
      for (int p = a.colStart[c]; p < a.colStart[c + 1]; p++) {
        upStart[Math.max(pivotOf[a.rowIndex[p]], pivotOf[c]) + 1]++;
      }
    }
    for (int c = 0; c < size; c++) {
      upStart[c + 1] += upStart[c];
    }
    int[] fill = upStart.clone();
    upRow = new int[a.nonZeros()];
    source = new int[a.nonZeros()];
    for (int c = 0; c < size; c++) {
      for (int p = a.colStart[c]; p < a.colStart[c + 1]; p++) {
        int i = pivotOf[a.rowIndex[p]];
        int j = pivotOf[c];
        int at = fill[Math.max(i, j)]++;
        upRow[at] = Math.min(i, j);
        source[at] = p;
      }
    }
    parent = Vec.filled(size, -1);
    lCount = new int[size];
    int[] seenIn = new int[size];
    for (int k = 0; k < size; k++) {
      seenIn[k] = k;
      for (int p = upStart[k]; p < upStart[k + 1]; p++) {
        for (int i = upRow[p]; seenIn[i] != k; i = parent[i]) {
          if (parent[i] == -1) {
            parent[i] = k;
          }
          lCount[i]++;
          seenIn[i] = k;
        }
      }
    }
    lStart = new int[size + 1];
    for (int k = 0; k < size; k++) {
      lStart[k + 1] = lStart[k] + lCount[k];
    }
    lRow = new int[lStart[size]];
    lValue = new double[lStart[size]];
    diagonal = new double[size];
  }

  /**
   * Minimum degree on the elimination graph. With wait, a row with a zero diagonal, as constraints have,
   * waits until a neighbor's elimination fills it, because it would be a zero pivot before that. Returns
   * null when only such rows are left: the matrix then needs regularization in any order. A row that
   * touches a large part of the matrix, such as a shared time step, comes last, as in Eigen's AMD: its
   * elimination would connect all of its neighbors.
   */
  private static int[] minimumDegree(Sparse a, boolean wait) {
    int n = a.cols;
    List<HashSet<Integer>> neighbors = new ArrayList<>(n);
    for (int i = 0; i < n; i++) {
      neighbors.add(new HashSet<>());
    }
    boolean[] zeroDiagonal = new boolean[n];
    java.util.Arrays.fill(zeroDiagonal, true);
    for (int c = 0; c < n; c++) {
      for (int p = a.colStart[c]; p < a.colStart[c + 1]; p++) {
        int r = a.rowIndex[p];
        if (r != c) {
          neighbors.get(r).add(c);
          neighbors.get(c).add(r);
        } else if (a.values[p] != 0.0) {
          zeroDiagonal[c] = false;
        }
      }
    }
    long[] key = new long[n];
    TreeSet<Long> queue = new TreeSet<>();
    for (int i = 0; i < n; i++) {
      key[i] = key(i, neighbors.get(i).size(), wait && zeroDiagonal[i], n);
      queue.add(key[i]);
    }
    int[] order = new int[n];
    for (int k = 0; k < n; k++) {
      long first = queue.pollFirst();
      if (first / n / n == WAITING) {
        return null;
      }
      int v = (int) (first % n);
      order[k] = v;
      HashSet<Integer> clique = neighbors.get(v);
      for (int u : clique) {
        HashSet<Integer> of = neighbors.get(u);
        queue.remove(key[u]);
        of.remove(v);
        for (int w : clique) {
          if (w != u) {
            of.add(w);
          }
        }
        key[u] = key(u, of.size(), false, n);
        queue.add(key[u]);
      }
      neighbors.set(v, null);
    }
    return order;
  }

  private static final int WAITING = 1;
  private static final int DENSE = 2;

  /** Orders by dense, then waiting, then degree, then index. */
  private static long key(int node, int degree, boolean waits, int n) {
    int tier = degree > Math.max(16.0, 10.0 * Math.sqrt(n)) ? DENSE : waits ? WAITING : 0;
    return ((long) tier * n + degree) * n + node;
  }

  @Override
  boolean factor(double delta, double gamma) {
    accuracy = 1.0;
    double[] y = new double[size];
    int[] seenIn = new int[size];
    int[] pattern = new int[size];
    for (int k = 0; k < size; k++) {
      int top = size;
      seenIn[k] = k;
      lCount[k] = 0;
      for (int p = upStart[k]; p < upStart[k + 1]; p++) {
        int i = upRow[p];
        y[i] += values[source[p]];
        int length = 0;
        for (; seenIn[i] != k; i = parent[i]) {
          pattern[length++] = i;
          seenIn[i] = k;
        }
        while (length > 0) {
          pattern[--top] = pattern[--length];
        }
      }
      double dk = y[k] + (perm[k] < numVars ? delta : -gamma);
      y[k] = 0.0;
      double unreduced = Math.abs(dk);
      for (; top < size; top++) {
        int i = pattern[top];
        double yi = y[i];
        y[i] = 0.0;
        int end = lStart[i] + lCount[i];
        for (int p = lStart[i]; p < end; p++) {
          y[lRow[p]] -= lValue[p] * yi;
        }
        double l = yi / diagonal[i];
        dk -= l * yi;
        lRow[end] = k;
        lValue[end] = l;
        lCount[i]++;
      }
      diagonal[k] = dk;
      if (dk == 0.0) {
        return false;
      }
      accuracy = Math.min(accuracy, Math.abs(dk) / unreduced);
    }
    return true;
  }

  /** Whether the last factorization can be trusted without pivoting. */
  boolean accurate() {
    return accuracy > 1e-10;
  }

  @Override
  double d(int i) {
    return diagonal[i];
  }

  @Override
  double[] solve(double[] b) {
    double[] x = new double[size];
    for (int k = 0; k < size; k++) {
      x[k] = b[perm[k]];
    }
    for (int c = 0; c < size; c++) {
      for (int p = lStart[c]; p < lStart[c + 1]; p++) {
        x[lRow[p]] -= lValue[p] * x[c];
      }
    }
    for (int k = 0; k < size; k++) {
      x[k] = Math.abs(diagonal[k]) > Double.MIN_NORMAL ? x[k] / diagonal[k] : 0.0;
    }
    for (int c = size - 1; c >= 0; c--) {
      for (int p = lStart[c]; p < lStart[c + 1]; p++) {
        x[c] -= lValue[p] * x[lRow[p]];
      }
    }
    double[] out = new double[size];
    for (int k = 0; k < size; k++) {
      out[perm[k]] = x[k];
    }
    return out;
  }
}
