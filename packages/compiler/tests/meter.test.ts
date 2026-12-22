import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Chain } from '../../engine';
import { compile } from '../src/browser';

const source = readFileSync('tests/fixtures/CW20Meter.cws', 'utf8');

test('optional reads, self calls, failures, replies and migration agree with the engine', async () => {
  const chain = new Chain();
  const id = chain.storeCode(source);
  const init = chain.instantiate('owner', id, {}, { admin: 'owner' });
  expect(init.ok, init.error).toBeTrue();
  const addr = init.address;
  const child = chain.instantiate('owner', id, {}, { admin: addr });
  expect(child.ok, child.error).toBeTrue();
  expect(chain.query(addr, { required: {} }).ok).toBeFalse();

  const input: string[] = [];
  const expected: unknown[] = [];
  function check(
    kind: 'query' | 'execute' | 'migrate' | 'child',
    msg: object,
    value: unknown = null
  ) {
    const result =
      kind === 'query' || kind === 'child'
        ? chain.query(kind === 'query' ? addr : child.address, msg)
        : kind === 'execute'
          ? chain.execute('owner', addr, msg)
          : chain.migrate('owner', addr, id, msg);
    const observed = result.ok ? result.data : { error: result.error };
    expect(observed, JSON.stringify(msg)).toEqual(value);
    input.push(JSON.stringify([kind, msg]));
    expected.push(observed);
  }
  check('query', { count: {} }, '7');
  check('query', { chain: {} }, '9');
  check('query', { present: {} }, false);
  check(
    'execute',
    { set: { value: '1' } },
    { error: 'Only the contract may set the count' }
  );
  check('execute', { advance: {} });
  check('query', { count: {} }, '3');
  check('execute', { reset: {} });
  check('query', { lazy: {} }, '0');
  check('query', { chain: {} }, '0');
  check('execute', { clear: {} });
  check('query', { chain: {} }, '4');
  check('query', { present: {} }, true);
  check('execute', { delegate: {} });
  check('query', { present: {} }, false);
  check('query', { required: {} }, '5');
  check('migrate', {});
  check('execute', { clear: {} });
  check('query', { chain: {} }, '5');
  check('query', { caught: {} }, false);
  check('execute', { attempt: {} });
  check('query', { caught: {} }, true);
  check('child', { chain: {} }, '9');
  check('execute', {
    upgrade: {
      target: child.address,
      code_id: id,
      payload: Buffer.from('{}').toString('base64'),
    },
  });
  check('child', { chain: {} }, '11');

  const { files, diagnostics } = compile(source);
  expect(diagnostics).toEqual([]);
  expect(files['Cargo.toml']).toContain('name = "cw20-meter"');
  mkdirSync('.cache', { recursive: true });
  const cwd = mkdtempSync(resolve('.cache/meter-'));
  try {
    for (const [file, text] of Object.entries(files))
      await Bun.write(join(cwd, file), text);
    await Bun.write(
      join(cwd, 'examples/meter.rs'),
      Bun.file('tests/fixtures/meter.rs')
    );
    await Bun.write(
      join(cwd, 'Cargo.toml'),
      files['Cargo.toml'] + '\n[dev-dependencies.serde_json]\nversion = "1"\n'
    );
    const run = Bun.spawnSync(
      ['cargo', 'run', '--quiet', '--example', 'meter'],
      {
        cwd,
        env: {
          ...process.env,
          CARGO_TARGET_DIR: resolve(
            process.env.CARGO_TARGET_DIR ?? '../../.cache/target'
          ),
        },
        stdin: Buffer.from(input.join('\n') + '\n'),
      }
    );
    expect(run.exitCode, run.stderr.toString()).toBe(0);
    const lines = run.stdout.toString().trim().split('\n');
    expect(lines.map((line) => JSON.parse(line))).toEqual(expected);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}, 180000);
