// The MessagePack subset of NT4: 64-bit integers without BigInt, shared text coders and finish() as a view.
// Usage: node test/msgpack.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { Writer, unpackAll } from '../src/msgpack.ts';

const encode = (write) => {
  const w = new Writer();
  write(w);
  return [...w.finish()];
};

// What the 64-bit branch wrote before it avoided BigInt
function reference64(v) {
  const view = new DataView(new ArrayBuffer(8));
  view.setBigInt64(0, BigInt(v));
  return [v < 0 ? 0xd3 : 0xcf, ...new Uint8Array(view.buffer)];
}

const wide = [
  2 ** 32,
  2 ** 32 + 1,
  72 * 60 * 1e6,
  2 ** 40 + 12345,
  2 ** 52,
  Number.MAX_SAFE_INTEGER,
  -(2 ** 31) - 1,
  -(2 ** 32),
  -(2 ** 32) - 1,
  -(2 ** 40) - 3,
  Number.MIN_SAFE_INTEGER,
];

test('int: 64-bit values are the same bytes as a BigInt write', () => {
  for (const v of wide) assert.deepEqual(encode((w) => w.int(v)), reference64(v), String(v));
});

test('int: values past the safe range still encode', () => {
  assert.deepEqual(encode((w) => w.int(2 ** 60)), reference64(2 ** 60));
  assert.deepEqual(encode((w) => w.int(-(2 ** 60))), reference64(-(2 ** 60)));
});

test('int: smaller values keep their short forms', () => {
  assert.deepEqual(encode((w) => w.int(0)), [0]);
  assert.deepEqual(encode((w) => w.int(127)), [127]);
  assert.deepEqual(encode((w) => w.int(128)), [0xcc, 128]);
  assert.deepEqual(encode((w) => w.int(65535)), [0xcd, 0xff, 0xff]);
  assert.deepEqual(encode((w) => w.int(65536)), [0xce, 0, 1, 0, 0]);
  assert.deepEqual(encode((w) => w.int(0xffffffff)), [0xce, 0xff, 0xff, 0xff, 0xff]);
  assert.deepEqual(encode((w) => w.int(-1)), [0xff]);
  assert.deepEqual(encode((w) => w.int(-32)), [0xe0]);
  assert.deepEqual(encode((w) => w.int(-33)), [0xd2, 0xff, 0xff, 0xff, 0xdf]);
  assert.deepEqual(encode((w) => w.int(-(2 ** 31))), [0xd2, 0x80, 0, 0, 0]);
});

test('int: values read back as written', () => {
  for (const v of [0, 5, 300, 70000, 2 ** 32 - 1, ...wide, -1, -200, -(2 ** 31)]) {
    const w = new Writer();
    w.int(v);
    assert.deepEqual(unpackAll(w.finish()), [v], String(v));
  }
});

test('unpack: 64-bit words read the same as BigInt', () => {
  let seed = 12345;
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0);
  for (let i = 0; i < 200; i++) {
    const bytes = new Uint8Array(9);
    const view = new DataView(bytes.buffer);
    view.setUint32(1, next());
    view.setUint32(5, next());
    bytes[0] = 0xcf;
    assert.equal(unpackAll(bytes)[0], Number(view.getBigUint64(1)));
    bytes[0] = 0xd3;
    assert.equal(unpackAll(bytes)[0], Number(view.getBigInt64(1)));
  }
});

test('strings, arrays and bin read back, including text past the first buffer', () => {
  const long = 'robot é中 '.repeat(300);
  const w = new Writer();
  w.array(4);
  w.str('/SmartDashboard/x');
  w.str(long);
  w.str('');
  w.bin(new Uint8Array([1, 2, 3]));
  assert.deepEqual(unpackAll(w.finish()), [['/SmartDashboard/x', long, '', new Uint8Array([1, 2, 3])]]);
});

test('finish returns the bytes written, and size counts them', () => {
  const w = new Writer();
  w.array(2);
  w.f64(1.5);
  w.bool(true);
  assert.equal(w.size, 1 + 9 + 1);
  const out = w.finish();
  assert.equal(out.length, 11);
  assert.deepEqual(unpackAll(out), [[1.5, true]]);
});

test('unpackAll reads from a view that does not start at its buffer', () => {
  const w = new Writer();
  w.array(1);
  w.str('abc');
  const bytes = w.finish();
  const padded = new Uint8Array(bytes.length + 3);
  padded.set(bytes, 3);
  assert.deepEqual(unpackAll(padded.subarray(3)), [['abc']]);
});
