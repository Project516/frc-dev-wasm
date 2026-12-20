package dev.project516.frcdevwasm.test;

/** AdvantageKit 27 on the shim: conduit reads the HAL, and a LoggedRobot runs with its receivers. */
public final class AdvantageKitTest {
  private AdvantageKitTest() {}

  private static final String CONDUIT =
      """
      package probe;

      import org.littletonrobotics.conduit.ConduitApi;
      import org.littletonrobotics.junction.LoggedPowerDistribution;
      import org.wpilib.hardware.hal.AllianceStationID;
      import org.wpilib.hardware.hal.ControlWord;
      import org.wpilib.hardware.power.PowerDistribution;
      import org.wpilib.simulation.DriverStationSim;
      import org.wpilib.simulation.SystemcoreSim;

      public final class Probe {
        public static String run() {
          DriverStationSim.setAllianceStationId(AllianceStationID.BLUE_2);
          DriverStationSim.setEnabled(true);
          DriverStationSim.setDsAttached(true);
          DriverStationSim.setEventName("CMPTX");
          DriverStationSim.setGameData("RBG");
          DriverStationSim.setMatchNumber(12);
          DriverStationSim.setJoystickName(0, "Pad");
          DriverStationSim.setJoystickAxesMaximumIndex(0, 2);
          DriverStationSim.setJoystickAxis(0, 1, 0.5);
          DriverStationSim.setJoystickButtonsMaximumIndex(0, 10);
          DriverStationSim.setJoystickButton(0, 1, true);
          DriverStationSim.setJoystickButton(0, 3, true);
          DriverStationSim.notifyNewData();
          SystemcoreSim.setVInVoltage(11.5);
          LoggedPowerDistribution.getInstance(0, 1, PowerDistribution.ModuleType.CTRE);

          ConduitApi conduit = ConduitApi.getInstance();
          conduit.captureData();

          ControlWord word = new ControlWord();
          word.update(conduit.getControlWord());
          StringBuilder out = new StringBuilder();
          out.append("station=").append(conduit.getAllianceStation()).append('\\n');
          out.append("event=").append(conduit.getEventName()).append('\\n');
          out.append("gameData=").append(conduit.getGameData()).append('\\n');
          out.append("match=").append(conduit.getMatchNumber()).append('\\n');
          out.append("enabled=").append(word.isEnabled()).append('\\n');
          out.append("name=").append(conduit.getJoystickName(0)).append('\\n');
          out.append("axis1=").append(conduit.getAxisValues(0)[1]).append('\\n');
          out.append("buttons=").append(conduit.getButtonValues(0)).append('\\n');
          out.append("battery=").append(conduit.getBatteryVoltage()).append('\\n');
          out.append("unplugged=").append(conduit.getJoystickName(1).isEmpty()).append('\\n');
          out.append("pdp=").append(conduit.getPDPModuleId()).append('/').append(conduit.getPDPChannelCount()).append('\\n');
          return out.toString();
        }
      }
      """;

  public static void run(Tests t) {
    t.test("AdvantageKit 27 reads the HAL through conduit", () -> {
      String result = VendorProbe.run("org/littletonrobotics/akit/akit-java", "", CONDUIT);
      if (result == null) {
        System.out.println("skipped: AdvantageKit 27 not downloaded");
        return;
      }
      VendorProbe.expectLines(
          result, "station=5", "event=CMPTX", "gameData=RBG", "match=12", "enabled=true", "name=Pad", "axis1=0.5",
          "buttons=10", "battery=11.5", "unplugged=true", "pdp=1/24");
    });
  }
}
