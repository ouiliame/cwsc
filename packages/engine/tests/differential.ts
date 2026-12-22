import { deepStrictEqual, strictEqual } from 'node:assert';
import { cpSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Chain, type Coin } from '../index';

const root = resolve(import.meta.dir, '../../..');
const cache = resolve(import.meta.dir, '../.cache');
mkdirSync(cache, { recursive: true });
const work = mkdtempSync(join(cache, 'behavior-'));
const harness = join(work, 'packages/compiler/tests/behavior');
const cargoEnv = {
  ...process.env,
  CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR ?? join(root, '.cache/target'),
};

// Generate into a new tree every time. This keeps the test independent
// of existing example builds and never edits packages/compiler/tests/behavior.
cpSync(join(root, 'packages/compiler/tests/behavior'), harness, {
  recursive: true,
  filter: (path) => !path.endsWith('/target'),
});
mkdirSync(join(harness, 'examples'), { recursive: true });
cpSync(join(import.meta.dir, 'oracle.rs'), join(harness, 'examples/oracle.rs'));
const fixtures = ['counter', 'atomic-swap', 'cw20-token', 'cw721-nft'];
for (const fixture of [...fixtures, 'lang-features', 'terraswap']) {
  const project = join(work, 'contracts/examples', fixture);
  const original = join(root, 'contracts/examples', fixture);
  cpSync(join(original, 'src'), join(project, 'src'), { recursive: true });
  cpSync(join(original, 'cwsproject.json'), join(project, 'cwsproject.json'));
  execFileSync(
    'bun',
    [
      'packages/compiler/src/cli.ts',
      'build',
      fixture === 'lang-features'
        ? join(project, 'src/Inheritance.cws')
        : project,
    ],
    { cwd: root }
  );
}
execFileSync('cargo', ['test', '--locked', '--quiet'], {
  cwd: harness,
  env: cargoEnv,
  stdio: 'inherit',
});

type Op = {
  kind: 'execute' | 'query' | 'instantiate';
  sender: string;
  msg: any;
  funds: Coin[];
};
const coin = (amount: number, denom = 'uatom') => ({
  amount: String(amount),
  denom,
});
const funded = [coin(100), coin(50, 'uosmo')];
const seed = Number(process.env.ENGINE_SEED ?? 0xc05a15);
let n = seed;
const draw = (count: number) => {
  n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
  return Math.floor((n / 2 ** 32) * count);
};
const account = () => ['owner', 'alice', 'bob'][draw(3)];
function scenario(
  fixture: string,
  initial: any,
  source: string,
  explicit = false
) {
  const ops: Op[] = [];
  const exec = (sender: string, msg: any, funds: Coin[] = []) =>
    ops.push({ kind: 'execute', sender, msg, funds });
  const query = (msg: any) =>
    ops.push({ kind: 'query', sender: 'owner', msg, funds: [] });
  ops.push({ kind: 'instantiate', sender: 'owner', msg: initial, funds: [] });
  let random = () => {};
  switch (fixture) {
    case 'counter': {
      const reset = (s: string, count?: number) =>
        exec(s, { reset: count === undefined ? {} : { count } });
      query({ count: {} });
      query({ owner: {} });
      if (explicit) {
        reset('owner', 3);
        reset('alice', 3);
        query({ count: {} });
        break;
      }
      exec('alice', { decrement: {} });
      exec('alice', { increment: {} });
      query({ count: {} });
      reset('alice', 42);
      query({ count: {} });
      reset('owner', 42);
      exec('alice', { decrement: {} });
      query({ count: {} });
      reset('owner');
      query({ count: {} });
      random = () => {
        const s = account();
        if (draw(3) === 0) reset(s, draw(15));
        else exec(s, draw(2) ? { increment: {} } : { decrement: {} });
        query({ count: {} });
      };
      break;
    }
    case 'atomic-swap': {
      const deposit = (...funds: Coin[]) =>
        exec('alice', { deposit: {} }, funds);
      const withdraw = (s: string) => exec(s, { withdraw: {} });
      query({ config: {} });
      deposit();
      deposit(coin(1, 'uosmo'));
      deposit(coin(2), coin(1, 'uosmo'));
      deposit(coin(37));
      query({ cache: {} });
      deposit(coin(37));
      withdraw('alice');
      withdraw('owner');
      withdraw('owner');
      query({ cache: {} });
      deposit(coin(37));
      random = () => {
        if (draw(2)) withdraw(draw(2) ? 'owner' : account());
        else deposit(coin(draw(120) + 1, draw(4) ? 'uatom' : 'uosmo'));
        query({ cache: {} });
      };
      break;
    }
    case 'cw20-token': {
      const transfer = (s: string, amount: number) =>
        exec(s, { transfer: { recipient: 'alice', amount } });
      const balance = (address: string) => query({ balance: { address } });
      const mint = { mint: { recipient: 'alice', amount: 5 } };
      balance('alice');
      transfer('owner', 0);
      transfer('alice', 1);
      transfer('owner', 30);
      transfer('owner', 12);
      transfer('alice', 9);
      balance('owner');
      balance('alice');
      exec('alice', mint);
      exec('owner', mint);
      query({ token_info: {} });
      exec('alice', { burn: { amount: 48 } });
      exec('alice', { burn: { amount: 10 } });
      balance('alice');
      query({ token_info: {} });
      random = () => {
        const recipient = account(),
          amount = draw(32),
          s = account();
        exec(
          s,
          [
            { mint: { recipient, amount } },
            { transfer: { recipient, amount } },
            { burn: { amount } },
          ][draw(3)]
        );
        balance(recipient);
        query({ token_info: {} });
      };
      break;
    }
    case 'cw721-nft': {
      const mint = {
        mint: { token_id: 'one', owner: 'alice', token_uri: 'ipfs://one' },
      };
      const transfer = { transfer_nft: { token_id: 'one', recipient: 'bob' } };
      const burn = { burn: { token_id: 'one' } };
      exec('alice', mint);
      exec('owner', mint);
      exec('owner', mint);
      query({ num_tokens: {} });
      exec('owner', transfer);
      exec('alice', transfer);
      query({ owner_of: { token_id: 'one' } });
      exec('alice', burn);
      exec('bob', burn);
      query({ num_tokens: {} });
      query({ owner_of: { token_id: 'one' } });
      exec('bob', burn);
      query({ collection_info: {} });
      random = () => {
        const token_id = ['one', 'two', 'three', 'four'][draw(4)];
        const recipient = account();
        exec(
          account(),
          [
            {
              mint: {
                token_id,
                owner: recipient,
                token_uri: 'ipfs://' + token_id,
              },
            },
            { transfer_nft: { recipient, token_id } },
            { burn: { token_id } },
          ][draw(3)]
        );
        query({ owner_of: { token_id } });
        query({ num_tokens: {} });
      };
      break;
    }
  }
  if (!explicit) for (let i = 0; i < 128; i++) random();
  return { fixture, source, ops };
}
const cases = [
  scenario('counter', {}, 'Counter'),
  scenario('counter', { count: 7, owner: 'alice' }, 'Counter', true),
  scenario('atomic-swap', { allowed_denom: 'uatom' }, 'AtomicSwap'),
  scenario(
    'cw20-token',
    { name: 'Test', symbol: 'TST', decimals: 6, initial_amount: 100 },
    'CW20Token'
  ),
  scenario('cw721-nft', { name: 'Test', symbol: 'NFT' }, 'CW721Nft'),
];
const input = cases.map((c) => JSON.stringify(c)).join('\n') + '\n';
const expected = execFileSync(
  'cargo',
  ['run', '--locked', '--quiet', '--example', 'oracle'],
  {
    cwd: harness,
    env: cargoEnv,
    input,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  }
)
  .trim()
  .split('\n');
let i = 0,
  failed = 0;
for (const { fixture, source, ops } of cases) {
  const chain = new Chain();
  chain.account('alice', funded);
  const id = chain.storeCode(
    readFileSync(
      join(work, 'contracts/examples', fixture, 'src', source + '.cws'),
      'utf8'
    )
  );
  let errors = 0;
  for (const { kind, sender, msg, funds } of ops) {
    const response =
      kind === 'instantiate'
        ? chain.instantiate(sender, id, msg, { label: 'fixture' })
        : kind === 'execute'
        ? chain.execute(sender, 'contract0', msg, funds)
        : chain.query('contract0', msg);
    const bank = Object.fromEntries(
      ['owner', 'alice', 'bob', 'contract0'].map((who) => [
        who,
        chain.accounts.find((a) => a.address === who)?.balances ?? [],
      ])
    );
    const observed = {
      events: response.events,
      data: response.data,
      error: response.error ?? null,
      state: chain.state('contract0'),
      bank,
    };
    const rust = JSON.parse(expected[i++]);
    try {
      strictEqual(response.ok, rust.error === null);
      deepStrictEqual(observed, rust);
    } catch (error) {
      if (failed++ < 5)
        console.error(
          { fixture, kind, sender, msg, funds, seed, position: i },
          error
        );
    }
    if (!response.ok) errors++;
  }
  deepStrictEqual(chain.replay().history, chain.history);
  console.log(fixture, ops.length, 'operations including', errors, 'errors');
}
strictEqual(i, expected.length);
console.log(i, 'comparisons, seed', seed);
strictEqual(failed, 0, 'differential mismatches');
