// The NT4 server's subscription options (periodic, all, topicsonly), its flush timer and
// the per-client subscription match cache. Runs on real timers. Usage: node test/nt4-server.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { Nt4Server, fromBridge } from '../src/nt4-server.ts';
import { unpackAll, Writer } from '../src/msgpack.ts';

const PROTOCOL = 'v4.1.networktables.first.wpi.edu';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let stamp = 1000;
const announce = (server, id, name) =>
  server.handleRobotMessage({ type: 'nt.announce', device: '', data: { id, name, type: 'double', properties: {} } });
const set = (server, id, value, ts = ++stamp) => server.handleRobotMessage({ type: 'nt.value', device: '', data: { id, ts, value } });

function connect(server, subscriptions, name = 'test') {
  const frames = [];
  const text = [];
  const conn = server.connect(`/nt/${name}`, [PROTOCOL], {
    text: (data) => text.push({ at: performance.now(), messages: JSON.parse(data) }),
    binary: (data) => frames.push({ at: performance.now(), values: unpackAll(data) }),
    close() {},
  });
  const subscribe = (topics, options, subuid = 1) =>
    conn.send(JSON.stringify([{ method: 'subscribe', params: { topics, subuid, options } }]));
  for (const [i, s] of subscriptions.entries()) subscribe(s.topics ?? [''], s.options, i + 1);
  return {
    conn,
    frames,
    text,
    subscribe,
    unsubscribe: (subuid) => conn.send(JSON.stringify([{ method: 'unsubscribe', params: { subuid } }])),
    values: () => frames.flatMap((f) => f.values),
  };
}

// Sets /a every few milliseconds for `ms`
async function feed(server, ms) {
  let i = 0;
  for (const end = performance.now() + ms; performance.now() < end; ) {
    set(server, 1, ++i);
    await sleep(5);
  }
  return i;
}

function serverWith(...names) {
  const server = new Nt4Server();
  names.forEach((name, i) => announce(server, i + 1, name));
  return server;
}

const gaps = (frames) => frames.slice(1).map((f, i) => f.at - frames[i].at);

test('values wait for the default period of 100 ms, and the latest one is sent', async () => {
  const server = serverWith('/a');
  const c = connect(server, [{ options: { prefix: true } }]);
  const last = await feed(server, 450);
  await sleep(150);
  assert.ok(c.frames.length >= 3 && c.frames.length <= 6, `${c.frames.length} frames`);
  assert.ok(gaps(c.frames).every((g) => g >= 85), gaps(c.frames).join(' '));
  assert.ok(c.frames.every((f) => f.values.length === 1));
  assert.equal(c.values().at(-1)[3], last);
  c.conn.close();
});

test('the first value goes out before a period has passed', async () => {
  const server = serverWith('/a');
  const c = connect(server, [{ options: { prefix: true } }]);
  const start = performance.now();
  set(server, 1, 1);
  await sleep(60);
  assert.equal(c.frames.length, 1);
  assert.ok(c.frames[0].at - start < 60);
  c.conn.close();
});

test('periodic 0.02 sends at that period', async () => {
  const server = serverWith('/a');
  const c = connect(server, [{ options: { prefix: true, periodic: 0.02 } }]);
  await feed(server, 450);
  await sleep(50);
  assert.ok(c.frames.length >= 10, `${c.frames.length} frames`);
  assert.ok(gaps(c.frames).every((g) => g >= 15), gaps(c.frames).join(' '));
  c.conn.close();
});

test('the Sim GUI gets every flush whatever period it asks for, as halsim_gui reads the robot instance', async () => {
  const server = serverWith('/a');
  const gui = connect(server, [{ options: { prefix: true } }], 'simgui');
  const glass = connect(server, [{ options: { prefix: true } }], 'glass');
  await feed(server, 450);
  await sleep(50);
  assert.ok(gui.frames.length >= 10, `${gui.frames.length} Sim GUI frames`);
  assert.ok(glass.frames.length <= 6, `${glass.frames.length} Glass frames`);
  gui.conn.close();
  glass.conn.close();
});

test('a period under 20 ms is raised to 20 ms', async () => {
  const server = serverWith('/a');
  const c = connect(server, [{ options: { prefix: true, periodic: 0.001 } }]);
  await feed(server, 300);
  assert.ok(c.frames.length <= 17, `${c.frames.length} frames`);
  assert.ok(gaps(c.frames).every((g) => g >= 15), gaps(c.frames).join(' '));
  c.conn.close();
});

test('the smallest period of a client wins, and a client falls back when that subscription ends', async () => {
  const server = serverWith('/a');
  const c = connect(server, [{ topics: [''], options: { prefix: true, periodic: 5 } }, { topics: ['/a'], options: { periodic: 0.02 } }]);
  await feed(server, 300);
  assert.ok(c.frames.length >= 6, `${c.frames.length} frames with the short period`);
  c.unsubscribe(2);
  const before = c.frames.length;
  await feed(server, 300);
  assert.ok(c.frames.length - before <= 1, `${c.frames.length - before} frames after it ended`);
  c.conn.close();
});

test('a topicsonly subscription does not shorten the period', async () => {
  const server = serverWith('/a');
  const c = connect(server, [
    { topics: [''], options: { prefix: true } },
    { topics: [''], options: { prefix: true, topicsonly: true, periodic: 0.02 } },
  ]);
  await feed(server, 450);
  assert.ok(c.frames.length <= 6, `${c.frames.length} frames`);
  c.conn.close();
});

test('an all subscription gets every value of a period, in order, and the others only the latest', async () => {
  const server = serverWith('/a');
  const all = connect(server, [{ options: { prefix: true, all: true } }]);
  const latest = connect(server, [{ options: { prefix: true } }]);
  for (let i = 1; i <= 5; i++) set(server, 1, i, 5_000_000_000 + i);
  await sleep(40);
  assert.deepEqual(all.values().map((v) => [v[1], v[3]]), [1, 2, 3, 4, 5].map((i) => [5_000_000_000 + i, i]));
  assert.deepEqual(latest.values().map((v) => v[3]), [5]);

  for (let i = 6; i <= 8; i++) set(server, 1, i, 5_000_000_000 + i);
  await sleep(40);
  assert.equal(all.frames.length, 1, 'held for the period');
  await sleep(120);
  assert.equal(all.frames.length, 2);
  assert.deepEqual(all.frames[1].values.map((v) => v[3]), [6, 7, 8]);
  assert.ok(all.frames[1].at - all.frames[0].at >= 85);
  assert.deepEqual(latest.frames[1].values.map((v) => v[3]), [8]);
  all.conn.close();
  latest.conn.close();
});

test('an all subscription wins over a plain one for the same topic', async () => {
  const server = serverWith('/a');
  const c = connect(server, [{ options: { prefix: true } }, { topics: ['/a'], options: { all: true } }]);
  for (let i = 1; i <= 3; i++) set(server, 1, i);
  await sleep(40);
  assert.deepEqual(c.values().map((v) => v[3]), [1, 2, 3]);
  c.conn.close();
});

test('another subscription to a topic neither sends its value again nor drops queued ones', async () => {
  const server = serverWith('/a', '/b');
  set(server, 2, 7);
  const c = connect(server, [{ topics: ['/a'], options: { all: true } }]);
  for (let i = 1; i <= 3; i++) set(server, 1, i);
  c.subscribe(['/a', '/b'], {}, 2);
  await sleep(40);
  assert.deepEqual(c.values().map((v) => v[3]), [1, 2, 3, 7]);
  c.subscribe(['/'], { prefix: true }, 3);
  await sleep(150);
  assert.equal(c.values().length, 4);
  for (let i = 4; i <= 6; i++) set(server, 1, i);
  await sleep(150);
  c.unsubscribe(2);
  c.unsubscribe(3);
  for (let i = 7; i <= 9; i++) set(server, 1, i);
  c.subscribe(['/a'], { all: true }, 1);
  await sleep(150);
  assert.deepEqual(c.values().slice(4).map((v) => v[3]), [4, 5, 6, 7, 8, 9], 'replaced with the same id');

  // The server does not send a client its own values, so the queue can end before the topic's last value
  for (let i = 10; i <= 11; i++) set(server, 1, i);
  c.conn.send(JSON.stringify([{ method: 'publish', params: { name: '/a', pubuid: 1, type: 'double' } }]));
  const own = new Writer();
  own.array(4);
  for (const n of [1, ++stamp, 1]) own.int(n);
  own.f64(12.5);
  c.conn.send(own.finish());
  c.subscribe(['/a'], { all: true }, 1);
  await sleep(150);
  assert.deepEqual(c.values().slice(10).map((v) => v[3]), [10, 11, 12.5], 'replaced after its own value');
  c.conn.close();
});

test('announces and unannounces are not held back by the period', async () => {
  const server = serverWith('/a');
  const c = connect(server, [{ options: { prefix: true } }]);
  set(server, 1, 1);
  await sleep(20);
  set(server, 1, 2);
  announce(server, 2, '/b');
  await sleep(45);
  const announced = c.text.flatMap((t) => t.messages).find((m) => m.method === 'announce' && m.params.name === '/b');
  assert.ok(announced, 'announced');
  assert.equal(c.frames.length, 1, 'the value still waits');
  c.conn.close();
});

test('the flush timer stops when nothing is pending, and with the last client', async () => {
  const server = serverWith('/a');
  assert.equal(server.flushTimer, undefined);
  const c = connect(server, [{ options: { prefix: true } }]);
  set(server, 1, 1);
  await sleep(40);
  set(server, 1, 2);
  assert.ok(server.flushTimer, 'a value waits for its period');
  await sleep(180);
  assert.equal(c.frames.length, 2);
  assert.equal(server.flushTimer, undefined);
  set(server, 1, 3);
  c.conn.close();
  assert.equal(server.flushTimer, undefined);
});

test('the match cache follows subscribe, unsubscribe and topic removal', async () => {
  const server = serverWith('/a');
  const fast = { periodic: 0.02 };
  const c = connect(server, [{ topics: ['/a'], options: fast }]);
  const received = async (value) => {
    const before = c.values().length;
    set(server, 1, value);
    await sleep(60);
    return c.values().length > before;
  };
  assert.ok(await received(1), 'exact subscription');
  c.unsubscribe(1);
  assert.ok(!(await received(2)), 'after unsubscribe');
  c.subscribe(['/'], { ...fast, prefix: true }, 2);
  assert.ok(await received(3), 'prefix subscription');
  c.unsubscribe(2);
  c.subscribe(['/'], { ...fast, prefix: true, topicsonly: true }, 3);
  assert.ok(!(await received(4)), 'topicsonly');
  c.unsubscribe(3);
  c.subscribe(['/'], { ...fast, prefix: true }, 4);

  server.handleRobotMessage({ type: 'nt.unannounce', device: '', data: { id: 1, name: '/a' } });
  announce(server, 7, '/a');
  const before = c.values().length;
  set(server, 7, 9);
  await sleep(60);
  const fresh = c.values().slice(before);
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0][3], 9);
  c.conn.close();
});

test('raw values decode with or without the native base64', () => {
  const expected = new Uint8Array([1, 2, 3, 250]);
  assert.deepEqual(fromBridge('raw', 'AQID+g=='), expected);
  const native = Uint8Array.fromBase64;
  Uint8Array.fromBase64 = undefined;
  try {
    assert.deepEqual(fromBridge('raw', 'AQID+g=='), expected);
  } finally {
    Uint8Array.fromBase64 = native;
  }
});
