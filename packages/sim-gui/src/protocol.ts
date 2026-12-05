// Joystick limits by WPILib year (message keys in docs/bridge-protocol.md).
export interface Protocol {
  maxButtons: number;
  maxPovs: number;
}

const PROTOCOLS: Record<string, Protocol> = {
  '2027': { maxButtons: 64, maxPovs: 8 },
};

export const protocolFor = (year: string): Protocol => PROTOCOLS[year] ?? PROTOCOLS['2027'];

// POVDirection bits: up 1, right 2, down 4, left 8. Index is the angle divided by 45.
const POV_BITS = [0x01, 0x03, 0x02, 0x06, 0x04, 0x0c, 0x08, 0x09];

/** The POV value the robot reads for an angle in degrees, -1 for centered. */
export function povBits(angle: number): number {
  return angle < 0 ? 0 : POV_BITS[Math.round(angle / 45) % 8];
}

/** The robot's view of a joystick. POV angles become bitmasks and counts are capped for the year. */
export function joystickInputs(
  protocol: Protocol,
  data: { axes: number[]; buttons: boolean[]; povs: number[] },
): Record<string, unknown> {
  return {
    '>axes': data.axes,
    '>buttons': data.buttons.slice(0, protocol.maxButtons),
    '>povs': data.povs.slice(0, protocol.maxPovs).map(povBits),
  };
}
