import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Ajv from 'ajv';
import { client } from '..';
import { parse } from '../../compiler/src/compiler';
import { inputSources } from '../../compiler/src/cli/sources';
import { Chain } from '../../engine';

const root = resolve(import.meta.dir, '../../..');
const counter = join(root, 'contracts/examples/counter/src/Counter.cws');

test('the generated TypeScript passes strict checking and calls a real interpreted instance', async () => {
  const src = await Bun.file(counter).text();
  const result = client(parse(src, counter))!;
  const cache = resolve(import.meta.dir, '../.cache');
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, 'client-'));
  try {
    const file = join(dir, 'client.ts');
    writeFileSync(file, result.typescript);
    writeFileSync(
      join(dir, 'consumer.ts'),
      `import {createClient, type Transport} from './client';
declare const transport: Transport<string>;
const c=createClient(transport,'contract0');
const reset:Promise<string>=c.execute.reset({count:4});
const count:Promise<number>=c.query.count();
const owner:Promise<string>=c.query.owner();
// @ts-expect-error U32 is a number
c.execute.reset({count:'4'});
// @ts-expect-error unknown message
c.query.noSuchHandler();
// @ts-expect-error no extra fields on increment
c.execute.increment({amount:3});`
    );
    const typecheck = Bun.spawnSync(
      [
        join(root, 'node_modules/.bin/tsc'),
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'ES2022',
        '--moduleResolution',
        'bundler',
        '--module',
        'ESNext',
        'consumer.ts',
      ],
      { cwd: dir }
    );
    expect(typecheck.stdout.toString() + typecheck.stderr.toString()).toBe('');
    expect(typecheck.exitCode).toBe(0);
    const { createClient } = await import(file);
    const chain = new Chain();
    const code = chain.storeCode(src);
    const init = chain.instantiate('alice', code, { count: 4 });
    const instance = createClient(
      {
        async execute(address: string, message: unknown) {
          const tx = chain.execute('alice', address, message);
          expect(tx.ok).toBe(true);
          return tx.id;
        },
        async query(address: string, message: unknown) {
          return chain.query(address, message).data;
        },
      },
      init.address
    );
    expect(await instance.execute.increment()).toBe(2);
    expect(await instance.query.count()).toBe(5);
    await instance.execute.reset();
    expect(await instance.query.count()).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('JSON Schema follows imported TerraSwap types and preserves the string amount', async () => {
  const path = join(root, 'contracts/examples/terraswap/src/TerraswapPair.cws');
  const unit = await (await inputSources(path)).load(path);
  const output = client(unit)!;
  const ajv = new Ajv();
  ajv.addSchema(output.schema, 'pair');
  const execute = ajv.getSchema('pair#/definitions/ExecuteMsg')!;
  const offer = (amount: unknown) => ({
    swap: { offer_asset: { info: { native_token: { denom: 'uaaa' } }, amount } },
  });
  expect(execute(offer('9007199254740993'))).toBe(true);
  expect(execute(offer(42))).toBe(false);
  expect(execute({ ...offer('1'), unexpected: {} })).toBe(false);
  const init = ajv.getSchema('pair#/definitions/InstantiateMsg')!;
  expect(init({ asset_infos: [], token_code_id: 4, asset_decimals: [6, 6] })).toBe(
    false
  );
  expect(output.typescript).toContain('Promise<Response_simulation>');
});

test('composed handlers, tuple payloads, unit tags, host messages and optional results', () => {
  const unit = parse(
    `enum Action { #Run, #Set([U128]), #Pause {} }
    contract Parent {
      #instantiate() {}
      exec #receive([action: Action]) {}
      query #value() -> U32? { return None; }
      query #other() { return 1; }
    }
    export contract Child extends Parent {
      exec #combine([a: U32,b: String]) {}
      migrate([action: Action]) {}
    }`,
    'Child.cws'
  );
  const output = client(unit)!;
  const ajv = new Ajv();
  ajv.addSchema(output.schema, 'child');
  const execute = ajv.getSchema('child#/definitions/ExecuteMsg')!;
  for (const msg of [
    { receive: 'run' },
    { receive: { pause: {} } },
    { receive: { set: '7' } },
    { combine: [1, 'ok'] },
  ])
    expect(execute(msg)).toBe(true);
  expect(execute({ receive: { action: 'run' } })).toBe(false);
  expect(execute({ combine: [1] })).toBe(false);
  expect(ajv.getSchema('child#/definitions/MigrateMsg')!('run')).toBe(true);
  expect(output.typescript).toContain('Response_value = number | null');
  expect(output.typescript).toContain('Response_other = unknown');
});

test('incomplete crates cannot silently generate a client', async () => {
  const file = join(root, 'contracts/examples/lang-features/src/Utilities.cws');
  const unit = await (await inputSources(file)).load(file);
  expect(() => client(unit)).toThrow('Incomplete Rust output');
});

test('stored proposals accept bank and Wasm envelopes for the enabled 1.5 capabilities', async () => {
  const file = join(root, 'packages/compiler/tests/fixtures/Governance.cws');
  const output = client(parse(await Bun.file(file).text(), file))!;
  const ajv = new Ajv();
  ajv.addSchema(output.schema, 'governance');
  const execute = ajv.getSchema('governance#/definitions/ExecuteMsg')!;
  const bank = {
    bank: { send: { to_address: 'alice', amount: [{ denom: 'utest', amount: '7' }] } },
  };
  const wasm = {
    wasm: {
      instantiate2: {
        code_id: 1,
        label: 'receiver',
        msg: 'e30=',
        salt: 'YQ==',
        funds: [],
      },
    },
  };
  expect(execute({ propose: { msgs: [bank, wasm] } })).toBe(true);
  expect(execute({ propose: { msgs: [bank.bank] } })).toBe(false);
  expect(execute({ forward: { message: wasm.wasm } })).toBe(true);
});
