import type { NtValue } from '@frc-dev-wasm/runtime';
import type { NtModel } from './nt.ts';

/** Glass's field size in meters when no field image is picked, which is its default. */
export const FIELD_LENGTH = 17.5483;
export const FIELD_WIDTH = 8.0519;

export const ROBOT_LENGTH = 0.8204;
export const ROBOT_WIDTH = 0.6858;

export interface Pose {
  x: number;
  y: number;
  deg: number;
}

export interface FieldObject {
  name: string;
  poses: Pose[];
}

const POSE_BYTES = 24;

/** Poses from a double[] topic, or from the little-endian raw encoding WPILib uses for long trajectories. */
function readPoses(value: NtValue | undefined): Pose[] | undefined {
  const poses: Pose[] = [];
  if (Array.isArray(value) && value.length % 3 === 0) {
    for (let i = 0; i < value.length; i += 3) poses.push({ x: Number(value[i]), y: Number(value[i + 1]), deg: Number(value[i + 2]) });
    return poses;
  }
  if (value instanceof Uint8Array && value.length % POSE_BYTES === 0) {
    const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
    for (let i = 0; i < value.length; i += POSE_BYTES) {
      poses.push({ x: view.getFloat64(i, true), y: view.getFloat64(i + 8, true), deg: view.getFloat64(i + 16, true) });
    }
    return poses;
  }
  return undefined;
}

/** The pose topics directly under a Field2d table. */
export function fieldObjects(nt: NtModel, table: string): FieldObject[] {
  const objects: FieldObject[] = [];
  for (const topic of nt.topics.values()) {
    if (!topic.name.startsWith(`${table}/`)) continue;
    const name = topic.name.slice(table.length + 1);
    if (name.includes('/') || name.startsWith('.') || (topic.type !== 'double[]' && topic.type !== 'raw')) continue;
    const poses = readPoses(topic.value);
    if (poses) objects.push({ name, poses });
  }
  return objects.sort((a, b) => (a.name === 'Robot' ? -1 : b.name === 'Robot' ? 1 : a.name < b.name ? -1 : 1));
}

export interface Ligament {
  angle: number;
  length: number;
  color: string;
  weight: number;
  children: Ligament[];
}

export interface Mechanism {
  width: number;
  height: number;
  background: string;
  roots: { x: number; y: number; ligaments: Ligament[] }[];
}

function number(nt: NtModel, name: string, fallback: number): number {
  const value = nt.value(name);
  return typeof value === 'number' ? value : fallback;
}

function children(nt: NtModel, path: string, test: (segment: string) => boolean): string[] {
  const found = new Set<string>();
  for (const name of nt.topics.keys()) {
    if (!name.startsWith(`${path}/`)) continue;
    const segment = name.slice(path.length + 1).split('/')[0];
    if (!segment.startsWith('.') && test(segment)) found.add(segment);
  }
  return [...found].sort();
}

function ligaments(nt: NtModel, path: string): Ligament[] {
  return children(nt, path, (s) => nt.value(`${path}/${s}/.type`) === 'line').map((name) => {
    const own = `${path}/${name}`;
    const color = nt.value(`${own}/color`);
    return {
      angle: number(nt, `${own}/angle`, 0),
      length: number(nt, `${own}/length`, 0),
      color: typeof color === 'string' ? color : '#ffffff',
      weight: number(nt, `${own}/weight`, 6),
      children: ligaments(nt, own),
    };
  });
}

/** Reads a Mechanism2d table in the layout WPILib publishes. */
export function readMechanism(nt: NtModel, table: string): Mechanism {
  const dims = nt.value(`${table}/dims`);
  const background = nt.value(`${table}/backgroundColor`);
  const [width, height] = Array.isArray(dims) && dims.length === 2 ? [Number(dims[0]), Number(dims[1])] : [1, 1];
  return {
    width,
    height,
    background: typeof background === 'string' ? background : '#000020',
    roots: children(nt, table, (s) => nt.value(`${table}/${s}/x`) !== undefined).map((name) => ({
      x: number(nt, `${table}/${name}/x`, 0),
      y: number(nt, `${table}/${name}/y`, 0),
      ligaments: ligaments(nt, `${table}/${name}`),
    })),
  };
}
