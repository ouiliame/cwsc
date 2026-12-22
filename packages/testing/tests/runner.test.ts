import { test, expect, afterAll } from 'bun:test';
import { strictEqual, deepStrictEqual } from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from 'node:fs';
import { join, resolve, relative } from 'node:path';
import {
  gen,
  fuzz,
  suite,
  invariant,
  property,
  test as example,
  type Scenario,
} from '../index';
import { Metrics, lcov } from '../metrics';
import { loadSource } from '../source';
import { prepare, runCase, Snapshots } from '../runner';

const root = resolve(import.meta.dir, '..');
const cache = join(root, '.cache');
mkdirSync(cache, { recursive: true });
const temp = mkdtempSync(join(cache, 'tests-'));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
const counter = '../../../contracts/examples/counter/src/Counter.cws';
const file = join(root, 'examples/counter.cwtest.ts');

function fixture(contract = counter, coverage = true) {
  return prepare(new Metrics(loadSource(file, suite(contract, [])), coverage));
}

async function run(item: Scenario, setup = fixture(), runs = 20) {
  return runCase(
    import.meta.path,
    counter,
    item,
    setup,
    { seed: 1, runs, coverage: true },
    new Snapshots(join(temp, 'fixtures.json'), false),
    0
  );
}

test('a failed property shrinks to its boundary and replays without prior tests', async () => {
  const item = property('threshold', gen.int(0, 1000), (t, n) => {
    t.instantiate('alice', { count: n });
    const count = t.query<number>({ count: {} });
    if (count > 39) strictEqual(count, 39);
  });
  const a = await run(item);
  expect(a.passed).toBe(false);
  expect(a.text).toContain('reduced input   40\n');
  expect(a.text).toContain('40 !== 39');
  expect(a.text).toContain('Counter.cws:11:5');
  expect(a.text).toContain('count  null → 40');
  expect(a.text).toContain("--filter 'threshold' --seed 1");
  expect((await run(item)).text).toBe(a.text);
});

test('the smallest failing byte input and a short message sequence retain their failure', async () => {
  const result = await run(
    fuzz('bounds', (t, b) => {
      t.instantiate();
      if (b.some((x) => x > 7)) throw Error('too big');
    })
  );
  expect(result.text).toContain('reduced input   [8]\n');
  const seq = await run(
    invariant('prefix', gen.pick(['increment', 'decrement']), {
      setup(t) {
        t.instantiate('alice', { count: 50 });
      },
      step(t, _, action) {
        t.execute('alice', { [action]: {} });
      },
      check(t) {
        if (t.query<number>({ count: {} }) > 51) throw Error('too high');
      },
    })
  );
  expect(seq.text).toContain('reduced input   ["increment","increment"]');
  expect(seq.text).toContain('count  51 → 52');
});

test('a shrink must not substitute an earlier error for the original failure', async () => {
  const input = { ...gen.int(1, 50), sample: () => 50 };
  const known = await run(
    property('identity', input, (t, n) => {
      t.instantiate();
      if (n < 10) t.execute('alice', { decrement: {} });
      if (n >= 15) throw Error('large count');
    })
  );
  expect(known.text).toContain('reduced input   15');
  expect(known.text).toContain('large count');
});

test('an attempted write and rollback appear in the failed trace', async () => {
  const path = join(temp, 'Rollback.cws');
  writeFileSync(
    path,
    `contract Rollback {
    state { count: U32 }
    #instantiate() { $state.count = 1; }
    exec #reject() {
      $state.count += 2;
      fail! "Rejected";
    }
  }`
  );
  const out = await run(
    example('reject', (t) => {
      t.instantiate();
      t.execute('alice', { reject: {} });
    }),
    fixture(path)
  );
  expect(out.passed).toBe(false);
  expect(out.text).toContain('count  1 → 3');
  expect(out.text).toContain('rollback');
  expect(out.text).toContain('count  3 → 1');
});

test('coverage distinguishes same-line branches, failed predicates and empty arms', async () => {
  const path = join(temp, 'Choices.cws');
  writeFileSync(
    path,
    `contract Choices {
    state { flag: Bool }
    #instantiate() {}
    exec #choose(value: Bool) { if value {}; if $state.flag? {}; $state.flag = value; }
    exec #missing() { if $state.flag {} }
    query #choice(value: Bool) -> U32 { return if value { 1 } else { 2 }; }
  }`
  );
  const item = example('arms', (t) => {
    t.instantiate();
    t.reject('alice', { missing: {} }, 'StdError');
    t.execute('alice', { choose: { value: false } });
    t.execute('alice', { choose: { value: true } });
    strictEqual(t.query({ choice: { value: false } }), 2);
    strictEqual(t.query({ choice: { value: true } }), 1);
  });
  const plain = fixture(path, false),
    measured = fixture(path);
  const a = await run(item, plain),
    b = await run(item, measured);
  expect(a.passed, a.text).toBe(true);
  expect(b.passed, b.text).toBe(true);
  expect(measured.metrics.branches.map(({ yes, no }) => [yes, no])).toEqual([
    [1, 1],
    [1, 1],
    [0, 0],
    [1, 1],
  ]);
  const report = lcov([measured.metrics, measured.metrics]);
  expect(report.match(/^SF:/gm)).toHaveLength(1);
  expect(report).toContain('BRF:8\nBRH:6');
  expect(report).toContain('DA:3,2');
  deepStrictEqual(measured.metrics.profile, plain.metrics.profile);
  deepStrictEqual(measured.chain.contracts, plain.chain.contracts);
});

test('helper work belongs to the caller, child executions and replies have separate rows', async () => {
  const path = join(root, 'examples/counter.cwtest.cws');
  const fx = fixture(path);
  const result = await run(
    example('callback', (t) => {
      t.instantiate();
      t.execute('alice', { test_decrement_at_zero: {} });
    }),
    fx
  );
  expect(result.passed).toBe(true);
  expect(fx.metrics.profile.get('reply #recover')?.steps).toBe(2);
  expect(fx.metrics.profile.get('exec #decrement')?.steps).toBe(3);
  const math = prepare(
    new Metrics(
      loadSource(
        file,
        suite('../../../contracts/lib/math/example.cws', [], {
          math: '../../../contracts/lib/math/src/lib.cws',
        })
      ),
      true
    )
  );
  await run(
    example('helper', (t) => {
      t.instantiate();
      strictEqual(t.query({ reams: { sheets: '501' } }), '2');
    }),
    math
  );
  expect(math.metrics.profile.get('query #reams')).toEqual({
    calls: 1,
    steps: 7,
    max: 7,
  });
});

function cli(...args: string[]) {
  const out = Bun.spawnSync(
    [process.execPath, join(root, '../compiler/src/cli.ts'), 'test', ...args],
    { cwd: root }
  );
  return {
    status: out.exitCode,
    text: out.stdout.toString() + out.stderr.toString(),
  };
}

test('the CLI finds suites, reports errors and commits snapshots only if all cases pass', () => {
  const dir = join(temp, 'suites');
  mkdirSync(dir);
  const spec = join(dir, 'test.cwtest.ts');
  const snap = spec + '.snap.json';
  writeFileSync(
    spec,
    `import {suite,test} from '../../../index';
    export default suite(${JSON.stringify(relative(dir, resolve(root, '../../contracts/examples/counter/src/Counter.cws')))},[
      test('before',t=>{ t.instantiate();t.matchSnapshot('zero'); }),
      test('failure',t=>{ t.instantiate();t.execute('bob',{reset:{}}); }),
    ]);`
  );
  const rejected = cli(dir, '--update');
  expect(rejected.status).toBe(1);
  expect(rejected.text).toContain('Unauthorized');
  expect(existsSync(snap)).toBe(false);
  expect(cli(dir, '--filter', 'before').text).toContain('Missing snapshot');
  expect(cli(dir, '--filter', 'before', '--update').status).toBe(0);
  expect(readFileSync(snap, 'utf8')).toContain('"count": 0');
  expect(cli(dir, '--filter', 'before').status).toBe(0);
  writeFileSync(
    snap,
    readFileSync(snap, 'utf8').replace('"count": 0', '"count": 1')
  );
  expect(cli(dir, '--filter', 'before').status).toBe(1);
  expect(cli(dir, '--filter', 'absent').status).toBe(1);
  expect(cli(dir, '--runs', '0').status).toBe(1);
});
