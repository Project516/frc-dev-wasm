package dev.project516.frcdevwasm.shim.math.jni;

public final class EigenJNIImpl {
  private EigenJNIImpl() {}

  public static void pow(double[] src, int rows, double exponent, double[] dst) {
    MatrixPow.pow(src, rows, exponent, dst);
  }
}
