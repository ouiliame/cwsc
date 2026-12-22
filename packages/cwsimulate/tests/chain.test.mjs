import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Chain, examples, inspect, registerExample } from '../dist/cwsimulate.js';
import { exercise } from './scenarios.mjs';

const bytes = (id) => readFileSync(new URL('../artifacts/' + id + '.wasm', import.meta.url));
const sources = Object.fromEntries(examples.map(({ id }) => [id, registerExample(bytes(id), id)]));

test('release Wasm executes eight contracts in Node', () => {
  const chain = exercise(Chain, sources, console.log);
  assert.deepEqual(chain.replay().history, chain.history);
});

test('the catalog rejects modified bytes, mislabeled files and edited source', () => {
  const corrupt = bytes('counter');
  corrupt[100] ^= 1;
  assert.throws(() => registerExample(corrupt), /checksum/);
  assert.throws(() => registerExample(bytes('cw20'), 'counter'), /checksum/);
  assert.throws(() => new Chain().storeCode(sources.counter + ' '), /interpreter/);
  assert.equal(inspect(sources.counter).name, 'Counter');
});

test('isolated instances, query purity, failed instantiation and branching history', () => {
  const c = new Chain();
  const id = c.storeCode(bytes('counter'));
  const bad = c.instantiate('alice', id, { count: -1 });
  assert.equal(bad.ok, false);
  assert.equal(c.contracts.length, 0);
  const a = c.instantiate('alice', id, { count: 4 }, { label: 'one', admin: 'alice' }).address;
  const b = c.instantiate('bob', id, {}).address;
  assert.equal(a, 'contract0');
  const mark = c.snapshot();
  c.execute('alice', a, { increment: {} });
  c.advanceBlock(15);
  const end = c.snapshot();
  c.restore(mark);
  const restored = Chain.importJSON(c.exportJSON());
  assert.equal(restored.query(a, { count: {} }).data, 4);
  assert.equal(restored.snapshot(), mark);
  restored.restore(end);
  assert.equal(restored.block.time, 1700000015);
  assert.equal(restored.query(a, { count: {} }).data, 5);
  assert.equal(restored.query(b, { count: {} }).data, 0);
  c.execute('alice', a, { decrement: {} });
  assert.throws(() => c.restore(end), /snapshot/);
  c.contracts[0].state.count = 90;
  c.transactions.at(-1).trace[0].diff.length = 0;
  assert.equal(c.state(a).count, 3);
  assert.equal(c.transactions.at(-1).trace[0].diff[0].after, 3);
  assert.equal(c.migrate('alice', a, id, {}).ok, false);
  assert.equal(c.execute(b, a, { increment: {} }).ok, false);
  assert.equal(c.state(a).count, 3);
});

test('bytes and JSON integers survive boundary crossings', () => {
  const c = new Chain();
  const initial_amount = '18446744073709551615';
  const tx = c.instantiate('alice', c.storeCode(sources.cw20), {
    name: 'Lumière 星',
    symbol: 'ABC',
    decimals: 6,
    initial_amount,
  });
  assert.ok(tx.ok, tx.error);
  const address = tx.address;
  assert.equal(c.query(address, { token_info: {} }).data.name, 'Lumière 星');
  assert.equal(c.query(address, { balance: { address: 'alice' } }).data, initial_amount);
  assert.equal(c.state(address).balances.alice, initial_amount);
  const failed = c.execute('alice', address, { mint: { recipient: 'bob', amount: 1 } });
  assert.equal(failed.ok, false);
  assert.equal(c.query(address, { balance: { address: 'bob' } }).data, 0);
  assert.equal(c.query(address, { balance: { address: 'alice' } }).data, initial_amount);
});

test('bank sends and account failures are atomic', () => {
  const c = new Chain();
  const coin = (amount) => ({ denom: 'test', amount });
  c.account('alice', [coin('9')]);
  assert.equal(c.send('alice', 'bob', [coin('3')]).ok, true);
  assert.equal(c.send('alice', 'bob', [coin('7')]).ok, false);
  assert.equal(c.balance('alice', 'test'), '6');
  assert.equal(c.balance('bob', 'test'), '3');
  assert.equal(c.events.length, 1);
  assert.equal(c.transactions.length, 2);
});

test('map keys retain arbitrary string token IDs', () => {
  const c = new Chain();
  const addr = c.instantiate('alice', c.storeCode(sources.cw721), {
    name: 'Maps',
    symbol: 'MAP',
  }).address;
  for (const token_id of ['\x00\x03key', '__proto__', 'constructor', '紙']) {
    const mint = { token_id, owner: 'alice', token_uri: 'ipfs://one' };
    const tx = c.execute('alice', addr, { mint });
    assert.ok(tx.ok, tx.error);
    assert.equal(c.state(addr).tokens[token_id].owner, 'alice');
    assert.equal(c.query(addr, { owner_of: { token_id } }).data.owner, 'alice');
  }
});

test('a rejected token transfer unwinds the parent pair and the native deposit', () => {
  const c = new Chain();
  const native = (amount) => [{ denom: 'uaaa', amount: String(amount) }];
  c.account('alice', native(1000000));
  const token_code_id = c.storeCode(sources['terraswap-token']);
  const token = c.instantiate('alice', token_code_id, {
    name: 'Example',
    symbol: 'EX',
    decimals: 8,
    minter: 'alice',
  }).address;
  const ok = (r) => {
    assert.ok(r.ok, r.error);
    return r;
  };
  const exec = (addr, msg, funds) => ok(c.execute('alice', addr, msg, funds));
  exec(token, { mint: { recipient: 'alice', amount: '400000' } });
  const pair_code_id = c.storeCode(sources['terraswap-pair']);
  const factory = ok(
    c.instantiate('owner', c.storeCode(sources['terraswap-factory']), {
      token_code_id,
      pair_code_id,
    })
  ).address;
  const asset_infos = [{ native_token: { denom: 'uaaa' } }, { token: { contract_addr: token } }];
  exec(factory, { create_pair: { asset_infos } });
  const {
    contract_addr: pair,
    liquidity_token: lp,
    asset_decimals,
  } = ok(c.query(factory, { pair: { asset_infos } })).data;
  assert.deepEqual(asset_decimals, [6, 8]);
  const deposit = {
    provide_liquidity: { assets: asset_infos.map((info) => ({ info, amount: '100000' })) },
  };
  const before = c.contracts;
  const failed = c.execute('alice', pair, deposit, native(100000));
  assert.equal(failed.error, 'InsufficientAllowance');
  assert.ok(failed.trace.find((s) => s.kind === 'rollback').diff.length);
  assert.equal(c.balance('alice', 'uaaa'), '1000000');
  assert.deepEqual(c.contracts, before);
  exec(token, { increase_allowance: { spender: pair, amount: '100000' } });
  assert.equal(c.state(token).allowances.alice[pair], '100000');
  exec(pair, deposit, native(100000));
  assert.equal(c.state(token).allowances.alice[pair], '0');
  exec(
    pair,
    { swap: { offer_asset: { info: asset_infos[0], amount: '10000' }, max_spread: '0.10' } },
    native(10000)
  );
  const hook = (addr, amount, msg) =>
    exec(addr, { send: { contract: pair, amount, msg: btoa(JSON.stringify(msg)) } });
  hook(token, '5000', { swap: { max_spread: '0.10' } });
  assert.equal(c.balance('alice', 'uaaa'), '895715');
  hook(lp, '100000', { withdraw_liquidity: {} });
  assert.equal(c.balance('alice', 'uaaa'), '1000000');
  assert.equal(c.state(token).balances.alice, '400000');
  assert.equal(ok(c.query(pair, { pool: {} })).data.total_share, '0');
});
