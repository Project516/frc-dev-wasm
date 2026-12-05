package dev.project516.frcdevwasm.shim.vendor.opencv.core;

/** org.opencv.core.CleanableMat, whose Cleaner deletes a Mat once nothing holds it. */
public final class CleanableMatImpl {
  private CleanableMatImpl() {}

  public static void n_delete(long handle) {
    MatImpl.n_delete(handle);
  }
}
