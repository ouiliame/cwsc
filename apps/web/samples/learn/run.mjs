// From the repository root: bun apps/web/samples/learn/run.mjs swap
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { deploy } from './simulator.mjs';

const samples = {
  counter: 'learn/Counter',
  owner: 'examples/Counter',
  escrow: 'learn/Escrow',
  swap: 'learn/Swap',
  refund: 'examples/AtomicSwap',
  cw20: 'examples/CW20Token',
  cw721: 'examples/CW721Nft',
  nameservice: 'examples/Nameservice',
  whitelist: 'examples/CW1Whitelist',
};

function build(name) {
  const source = 'apps/web/samples/' + samples[name] + '.cws';
  const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] };
  const manifest = execFileSync('bun', ['packages/compiler/src/cli.ts', 'build', source], options).trim();
  // Start Cargo inside the crate for its local .cargo/config.toml. Read the
  // artifact path from Cargo so CARGO_TARGET_DIR and package names can vary.
  const lines = execFileSync('cargo', ['wasm', '--message-format=json-render-diagnostics'], {
    ...options, cwd: dirname(manifest),
    env: { ...process.env, CARGO_TARGET_DIR: resolve(process.env.CARGO_TARGET_DIR || '.cache/target') },
  });
  const files = lines.trim().split('\n').map(line => JSON.parse(line))
    .flatMap(event => event.filenames ?? []).filter(file => file.endsWith('.wasm'));
  assert.equal(files.length, 1);
  return files[0];
}

const coin = (amount, denom) => ({ amount: String(amount), denom });
const give = coin(37, 'uatom');
const want = coin(12, 'uosmo');
const accounts = { alice: [coin(100, 'uatom')], bob: [coin(50, 'uosmo')] };
const refused = (action, message) => {
  assert.throws(action, error => {
    assert.equal(error.message, message);
    console.log(error.message);
    return true;
  });
};

const scenarios = {
  counter(module) {
    const c = deploy(module, 'alice', { start: 7 });
    c.execute('bob', { increment: {} });
    assert.equal(c.query({ count: {} }), 8);
    const second = deploy(module, 'alice', {});
    assert.equal(second.query({ count: {} }), 0);
    console.log('count =', c.query({ count: {} }));
  },
  owner(module) {
    const c = deploy(module, 'alice', { count: 7 });
    c.execute('bob', { increment: {} });
    refused(() => c.execute('bob', { reset: {} }), 'Unauthorized');
    assert.equal(c.query({ count: {} }), 8);
    c.execute('alice', { reset: {} });
    assert.equal(c.query({ count: {} }), 0);
    refused(() => c.execute('bob', { decrement: {} }), 'CountIsZeroError');
    c.execute('alice', { reset: { count: 42 } });
    assert.equal(c.query({ count: {} }), 42);
    c.execute('alice', { reset: { count: 0 } });
    assert.equal(c.query({ count: {} }), 0);
    console.log('count =', c.query({ count: {} }));
  },
  escrow(module) {
    refused(() => deploy(module, 'alice', { want }), 'InvalidOffer');
    const c = deploy(module, 'alice', { want }, [give], accounts);
    const terms = c.query({ terms: {} });
    assert.deepEqual(terms, { maker: 'alice', give, want });
    console.log(JSON.stringify(terms));
    assert.equal(c.balance('alice', 'uatom'), '63');
    refused(() => c.execute('bob', { cancel: {} }), 'Unauthorized');
    assert.equal(c.query({ open: {} }), true);
    c.execute('alice', { cancel: {} });
    assert.equal(c.balance('alice', 'uatom'), '100');
    assert.equal(c.query({ open: {} }), false);
    console.log('alice:', c.balance('alice', 'uatom'), 'uatom');
  },
  swap(module) {
    const take = { take: {} };
    // In a second instance the bank rejects the last send, after the first
    // one has run. Neither the storage removal nor any transfer can persist.
    const blocked = deploy(module, 'alice', { want }, [give], accounts, 'bob');
    refused(() => blocked.execute('bob', take, [want]), 'Bank rejected recipient');
    assert.equal(blocked.query({ open: {} }), true);
    assert.equal(blocked.balance('alice', 'uosmo'), '0');
    assert.equal(blocked.balance('bob', 'uosmo'), '50');
    assert.equal(blocked.balance('contract', 'uatom'), '37');

    const c = deploy(module, 'alice', { want }, [give], accounts);
    refused(() => c.execute('bob', take, [coin(11, 'uosmo')]), 'WrongPayment');
    assert.equal(c.balance('bob', 'uosmo'), '50');
    assert.equal(c.query({ open: {} }), true);
    c.execute('bob', take, [want]);
    assert.equal(c.query({ open: {} }), false);
    for (const [user, atom, osmo] of [['alice', '63', '12'], ['bob', '37', '38'], ['contract', '0', '0']]) {
      assert.equal(c.balance(user, 'uatom'), atom);
      assert.equal(c.balance(user, 'uosmo'), osmo);
      console.log(user + ':', atom, 'uatom,', osmo, 'uosmo');
    }
    refused(() => c.execute('bob', take, [want]), 'Closed');
    assert.equal(c.balance('bob', 'uosmo'), '38');
  },
  refund(module) {
    const c = deploy(module, 'owner', { allowed_denom: 'uatom' }, [], accounts);
    c.execute('alice', { deposit: {} }, [give]);
    assert.deepEqual(c.query({ cache: {} }), { sender_address: 'alice', deposited_amount: give });
    refused(() => c.execute('alice', { deposit: {} }, [give]), 'DepositPending');
    refused(() => c.execute('alice', { withdraw: {} }), 'Unauthorized');
    assert.equal(c.balance('alice', 'uatom'), '63');
    c.execute('owner', { withdraw: {} });
    assert.equal(c.balance('alice', 'uatom'), '100');
    console.log('alice:', c.balance('alice', 'uatom'), 'uatom');
    refused(() => c.execute('owner', { withdraw: {} }), 'NoDeposit');
  },
  cw20(module) {
    const c = deploy(module, 'owner', { name: 'Test', symbol: 'TST', decimals: 6, initial_amount: 100 });
    const transfer = amount => ({ transfer: { recipient: 'alice', amount } });
    const balance = address => c.query({ balance: { address } });
    assert.equal(balance('alice'), 0);
    c.execute('owner', transfer(30));
    c.execute('owner', transfer(12));
    c.execute('alice', transfer(9));
    assert.equal(balance('owner'), 58);
    assert.equal(balance('alice'), 42);
    assert.equal(c.query({ token_info: {} }).total_supply, 100);
    c.execute('owner', { mint: { recipient: 'alice', amount: 5 } });
    assert.equal(balance('alice'), 47);
    assert.equal(c.query({ token_info: {} }).total_supply, 105);
    c.execute('alice', { burn: { amount: 10 } });
    assert.equal(balance('alice'), 37);
    assert.equal(c.query({ token_info: {} }).total_supply, 95);
    console.log('alice:', balance('alice'), 'supply:', c.query({ token_info: {} }).total_supply);
  },
  cw721(module) {
    const c = deploy(module, 'owner', { name: 'Test', symbol: 'NFT' });
    const token_id = 'one';
    const mint = { mint: { token_id, owner: 'alice', token_uri: 'ipfs://one' } };
    c.execute('owner', mint);
    refused(() => c.execute('owner', mint), 'AlreadyMinted');
    c.execute('alice', { transfer_nft: { token_id, recipient: 'bob' } });
    const token = c.query({ owner_of: { token_id } });
    assert.deepEqual(token, { owner: 'bob', token_uri: 'ipfs://one' });
    console.log(JSON.stringify(token));
    c.execute('bob', { burn: { token_id } });
    assert.equal(c.query({ num_tokens: {} }), 0);
    refused(() => c.execute('bob', { burn: { token_id } }), 'TokenNotFound');
  },
  nameservice(module) {
    const c = deploy(module, 'owner', { purchase_price: give, transfer_price: want }, [], accounts);
    const name = 'iris';
    const register = { register: { name } };
    const owner = () => c.query({ resolve: { name } }).owner;
    refused(() => c.execute('alice', register), 'InsufficientFunds');
    c.execute('alice', register, [give]);
    assert.equal(owner(), 'alice');
    c.execute('bob', register, [coin(1, 'uosmo')]);
    assert.equal(owner(), 'bob');
    console.log('After a second registration:', owner());
    c.execute('bob', { transfer: { name, recipient: 'alice' } });
    assert.equal(owner(), 'alice');
  },
  whitelist(module) {
    const c = deploy(module, 'owner', {});
    const admin = 'alice';
    const member = () => c.query({ is_admin: { address: admin } });
    refused(member, 'StdError');
    c.execute('owner', { add_admin: { admin } });
    assert.equal(member(), true);
    refused(() => c.execute('alice', { freeze: {} }), 'Unauthorized');
    c.execute('owner', { remove_admin: { admin } });
    assert.equal(member(), false);
    console.log('is_admin =', member());
    c.execute('owner', { freeze: {} });
    refused(() => c.execute('owner', { add_admin: { admin } }), 'ContractFrozen');
  },
};

const [name, wasm] = process.argv.slice(2);
if (!Object.hasOwn(samples, name)) throw Error('Choose ' + Object.keys(samples).join(', '));
scenarios[name](new WebAssembly.Module(readFileSync(wasm || build(name))));
