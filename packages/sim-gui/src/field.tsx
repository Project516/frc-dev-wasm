import { useEffect, useRef } from 'preact/hooks';
import { useStore } from './context.ts';
import { FIELD_LENGTH, FIELD_WIDTH, ROBOT_LENGTH, ROBOT_WIDTH, fieldObjects, readMechanism, type FieldObject, type Ligament, type Mechanism } from './field.ts';
import { Panel } from './ui.tsx';

const CHART_COLORS = ['blue', 'green', 'orange', 'purple', 'yellow'];
const FALLBACKS: Record<string, string> = {
  red: '#f14c4c',
  blue: '#3794ff',
  green: '#89d185',
  orange: '#d18616',
  purple: '#b180d7',
  yellow: '#e2c08d',
};

function chartColor(el: HTMLElement, name: string): string {
  return getComputedStyle(el).getPropertyValue(`--vscode-charts-${name}`).trim() || FALLBACKS[name];
}

function objectColors(el: HTMLElement, objects: FieldObject[]): string[] {
  let next = 0;
  return objects.map((o) => (o.name === 'Robot' ? chartColor(el, 'red') : chartColor(el, CHART_COLORS[next++ % CHART_COLORS.length])));
}

/** Runs `draw` on a canvas sized to its container, whenever NT values change or the view resizes. */
function useCanvas(aspect: number | undefined, draw: (ctx: CanvasRenderingContext2D, width: number, height: number, scale: number) => void) {
  const { nt } = useStore();
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(draw);
  latest.current = draw;
  const request = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !aspect) return;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const width = canvas.clientWidth;
      if (!width) return;
      const height = Math.round(width * aspect);
      const scale = window.devicePixelRatio || 1;
      canvas.style.height = `${height}px`;
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(scale, scale);
      latest.current(ctx, width, height, scale);
    };
    request.current = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const unsubscribe = nt.onChange(request.current);
    const observer = new ResizeObserver(request.current);
    observer.observe(canvas);
    request.current();
    return () => {
      unsubscribe();
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [nt, aspect]);

  useEffect(() => request.current());
  return { ref, request };
}

/** Draws the objects on a field `width` pixels long, `m` pixels per meter, origin at the bottom left. */
function drawObjects(ctx: CanvasRenderingContext2D, width: number, height: number, objects: FieldObject[], colors: string[]): void {
  const m = width / FIELD_LENGTH;
  objects.forEach((object, i) => {
    ctx.strokeStyle = colors[i];
    ctx.fillStyle = colors[i];
    ctx.lineWidth = 2;
    const isRobot = object.name === 'Robot';
    if (object.poses.length > 1) {
      ctx.beginPath();
      object.poses.forEach((p, j) => {
        const px = p.x * m;
        const py = height - p.y * m;
        if (j === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      return;
    }
    for (const pose of object.poses) {
      const cx = pose.x * m;
      const cy = height - pose.y * m;
      const rad = (pose.deg * Math.PI) / 180;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-rad);
      if (isRobot) {
        const l = ROBOT_LENGTH * m;
        const w = ROBOT_WIDTH * m;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(-l / 2, -w / 2, l, w);
        ctx.globalAlpha = 1;
        ctx.strokeRect(-l / 2, -w / 2, l, w);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(l / 2, 0);
        ctx.stroke();
      } else {
        const r = Math.max(0.12 * m, 4);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(r * 2, 0);
        ctx.stroke();
      }
      ctx.restore();
    }
  });
}

const pose = (n: number) => n.toFixed(2);

function FieldView({ table }: { table: string }) {
  const { nt } = useStore();
  nt.values.value;
  const objects = fieldObjects(nt, table);
  const { ref } = useCanvas(FIELD_WIDTH / FIELD_LENGTH, (ctx, width, height) => {
    const el = ref.current!;
    ctx.fillStyle = getComputedStyle(el).getPropertyValue('--vscode-editorWidget-background').trim() || '#252526';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = getComputedStyle(el).getPropertyValue('--vscode-editorWidget-border').trim() || '#454545';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(width / 2, 0);
    ctx.lineTo(width / 2, height);
    ctx.stroke();
    ctx.strokeRect(0.5, 0.5, width - 1, height - 1);
    drawObjects(ctx, width, height, objects, objectColors(el, objects));
  });
  const colors = ref.current ? objectColors(ref.current, objects) : [];
  return (
    <div class="field">
      <h3>{table}</h3>
      <canvas ref={ref} class="field-canvas" role="img" aria-label={`Field view of ${table}`} />
      <ul class="legend">
        {objects.map((o, i) => (
          <li>
            <span class="swatch" style={{ background: colors[i] }} aria-hidden="true" />
            <span class="grow">{o.name}</span>
            <span class="value">
              {o.poses.length === 1
                ? `${pose(o.poses[0].x)} m, ${pose(o.poses[0].y)} m, ${o.poses[0].deg.toFixed(1)} deg`
                : `${o.poses.length} poses`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function drawLigaments(ctx: CanvasRenderingContext2D, items: Ligament[], x: number, y: number, parentAngle: number, k: number): void {
  for (const item of items) {
    const angle = parentAngle + (item.angle * Math.PI) / 180;
    const ex = x + Math.cos(angle) * item.length * k;
    const ey = y - Math.sin(angle) * item.length * k;
    ctx.strokeStyle = item.color;
    ctx.lineWidth = item.weight;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    drawLigaments(ctx, item.children, ex, ey, angle, k);
  }
}

function drawMechanism(ctx: CanvasRenderingContext2D, width: number, height: number, mechanism: Mechanism): void {
  const k = width / mechanism.width;
  ctx.fillStyle = mechanism.background;
  ctx.fillRect(0, 0, width, height);
  for (const root of mechanism.roots) drawLigaments(ctx, root.ligaments, root.x * k, height - root.y * k, 0, k);
}

function MechanismView({ table }: { table: string }) {
  const { nt } = useStore();
  nt.values.value;
  const mechanism = readMechanism(nt, table);
  const aspect = mechanism.width > 0 && mechanism.height > 0 ? mechanism.height / mechanism.width : 1;
  const { ref } = useCanvas(aspect, (ctx, width, height) => drawMechanism(ctx, width, height, mechanism));
  return (
    <div class="field">
      <h3>{table}</h3>
      <canvas ref={ref} class="field-canvas mechanism" role="img" aria-label={`Mechanism view of ${table}`} />
    </div>
  );
}

export function Field() {
  const { nt } = useStore();
  nt.structure.value;
  nt.values.value;
  const fields = nt.tablesOfType('Field2d');
  if (fields.length === 0) return null;
  return (
    <Panel id="field" title="Field" wide>
      {fields.map((table) => (
        <FieldView table={table} />
      ))}
    </Panel>
  );
}

export function Mechanisms() {
  const { nt } = useStore();
  nt.structure.value;
  nt.values.value;
  const tables = nt.tablesOfType('Mechanism2d');
  if (tables.length === 0) return null;
  return (
    <Panel id="mechanisms" title="Mechanisms">
      {tables.map((table) => (
        <MechanismView table={table} />
      ))}
    </Panel>
  );
}
