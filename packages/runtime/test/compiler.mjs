// JavaCompiler's use of the JVM under Node, with a fake JVM: which files it writes and when.
// Usage: node test/compiler.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { JavaCompiler } from '../src/compiler.ts';
import { Jvm } from '../src/jvm.ts';

const realCreate = Jvm.create;
test.after(() => (Jvm.create = realCreate));

// A JVM whose javac records each call and the files that existed at that moment
function fakeJvm() {
  const files = new Map();
  const calls = [];
  let running = 0;
  let overlap = false;
  const compiler = {
    async compile(zipPath, classpath) {
      running++;
      overlap ||= running > 1;
      calls.push({ classpath: classpath.split(':'), files: new Map(files) });
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return JSON.stringify({ success: true, diagnostics: [] });
    },
  };
  const lib = { dev: { project516: { frcdevwasm: { tools: { Compiler: Promise.resolve(compiler) }, vendor: { VendorTransform: Promise.resolve({}) } } } } };
  return {
    files,
    calls,
    compiler,
    overlapped: () => overlap,
    jvm: {
      runLibrary: async () => lib,
      writeFile: (path, data) => files.set(path, data),
      readFile: async () => new Uint8Array([1]),
      dispose() {},
    },
  };
}

function compilerWith(fake, year = '2026') {
  Jvm.create = async () => fake.jvm;
  return new JavaCompiler({ year, wpilibClasspath: ['/app/wpilib.jar'], tools: '/app/tools.jar', jvmLoader: 'loader.js' });
}

const classesPath = (call) => call.classpath.find((entry) => entry.includes('frcdevwasm-classes'));
const emptied = (fake) => [...fake.files].filter(([path]) => path.includes('frcdevwasm-classes')).every(([, data]) => data.length === 0);

test('the classes of each compile get a path of their own, emptied afterwards', async () => {
  const fake = fakeJvm();
  const compiler = compilerWith(fake);
  await compiler.compile({ 'A.java': 'class A {}' }, { classes: new Uint8Array([1, 2, 3]) });
  await compiler.compile({ 'A.java': 'class A {}' }, { classes: new Uint8Array([4, 5, 6]) });
  await compiler.compile({ 'A.java': 'class A {}' });

  const [first, second, third] = fake.calls;
  assert.ok(classesPath(first) && classesPath(second));
  assert.notEqual(classesPath(first), classesPath(second), 'a jar that javac has opened is never rewritten');
  assert.equal(classesPath(third), undefined);
  assert.deepEqual([...first.files.get(classesPath(first))], [1, 2, 3], 'the classes are there while javac runs');
  assert.deepEqual([...second.files.get(classesPath(second))], [4, 5, 6]);
  assert.equal(fake.files.size > 0 && emptied(fake), true, 'both jars are emptied');
});

test('the classes are emptied when javac throws', async () => {
  const fake = fakeJvm();
  const compiler = compilerWith(fake);
  await compiler.compile({ 'A.java': 'class A {}' });
  fake.compiler.compile = async () => {
    throw new Error('javac failed');
  };
  await assert.rejects(compiler.compile({ 'A.java': 'class A {}' }, { classes: new Uint8Array([9]) }), /javac failed/);
  assert.ok([...fake.files.keys()].some((path) => path.includes('frcdevwasm-classes')));
  assert.ok(emptied(fake));
});

for (const [year, group] of [['2026', 'edu.wpi.first'], ['2027', 'org.wpilib']]) {
  test(`${year}: warm-up compiles a class that uses WPILib when no build came first`, async () => {
    const fake = fakeJvm();
    const compiler = compilerWith(fake, year);
    const sources = [];
    const run = compiler.run.bind(compiler);
    compiler.run = (entries, options) => {
      sources.push(...Object.values(entries));
      return run(entries, options);
    };
    await compiler.warmUp();
    assert.equal(fake.calls.length, 1);
    assert.ok(sources.some((source) => source.includes(`${group}.math.geometry.Rotation2d`)), String(sources));
  });

  test(`${year}: warm-up skips its compile once a build is queued or done`, async () => {
    const fake = fakeJvm();
    const compiler = compilerWith(fake, year);
    const warm = compiler.warmUp();
    const build = compiler.compile({ 'Robot.java': 'class Robot {}' });
    await Promise.all([warm, build]);
    await compiler.warmUp();
    assert.equal(fake.calls.length, 1, 'only the build compiled');
    assert.equal(fake.overlapped(), false);
  });
}
