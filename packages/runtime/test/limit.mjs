// Concurrent reads of project files under Node. Usage: node test/limit.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { FILE_CONCURRENCY, limiter } from '../src/limit.ts';
import { loadTestSources } from '../src/project.ts';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('limiter runs at most max tasks at once and returns each result', async () => {
  const limit = limiter(3);
  let running = 0;
  let peak = 0;
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      limit(async () => {
        peak = Math.max(peak, ++running);
        await sleep(i % 4);
        running--;
        return i;
      })
    )
  );
  assert.deepEqual(results, Array.from({ length: 20 }, (_, i) => i));
  assert.equal(peak, 3);
});

test('limiter frees its slot when a task throws', async () => {
  const limit = limiter(1);
  await assert.rejects(limit(async () => Promise.reject(new Error('boom'))), /boom/);
  assert.equal(await limit(async () => 'after'), 'after');
});

test('test sources are read concurrently, within the limit, in listing order', async () => {
  const names = Array.from({ length: 30 }, (_, i) => `src/test/java/demo/T${String(i).padStart(2, '0')}.java`);
  let running = 0;
  let peak = 0;
  const files = {
    list: async (dir) => (dir === 'src/test/java/' ? names : ['src/test/resources/a.txt']),
    read: async (path) => {
      peak = Math.max(peak, ++running);
      // Later files answer first, so a result order that follows completion would show
      await sleep(path.endsWith('T00.java') ? 20 : 1);
      running--;
      return path.endsWith('T07.java') ? undefined : new TextEncoder().encode(path);
    },
  };
  const sources = await loadTestSources(files);
  assert.ok(peak > 1, `peak ${peak}`);
  assert.ok(peak <= FILE_CONCURRENCY, `peak ${peak}`);
  const expected = [...names.filter((n) => !n.endsWith('T07.java')).map((n) => n.slice('src/test/java/'.length)), 'a.txt'];
  assert.deepEqual(Object.keys(sources), expected);
  assert.equal(new TextDecoder().decode(sources['a.txt']), 'src/test/resources/a.txt');
});
