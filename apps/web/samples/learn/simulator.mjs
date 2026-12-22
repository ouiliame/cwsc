// A single-instance simulator for the tutorial's cosmwasm-std 1.5 contracts.
// Only run the bundled examples. This host has no gas limit or module validator.
// ABI: https://github.com/CosmWasm/cosmwasm/tree/v1.5.11/packages/std/src
import assert from 'node:assert/strict';

const env = {
  block: { height: 1, time: '1000000000', chain_id: 'tutorial' },
  transaction: null,
  contract: { address: 'contract' },
};

// Each entry point gets fresh linear memory. Only the host keeps storage.
function invoke(module, storage, entry, args) {
  // A Region holds three u32s: offset, capacity, length. allocate can grow
  // memory, so views must be taken after allocation and never cached.
  function read(ptr) {
    const [offset, , length] = new Uint32Array(wasm.memory.buffer, ptr, 3);
    return Buffer.from(new Uint8Array(wasm.memory.buffer, offset, length));
  }
  function write(bytes) {
    const ptr = wasm.allocate(bytes.length);
    const region = new Uint32Array(wasm.memory.buffer, ptr, 3);
    assert(bytes.length <= region[1]);
    new Uint8Array(wasm.memory.buffer, region[0], bytes.length).set(bytes);
    region[2] = bytes.length;
    return ptr;
  }
  const host = {
    abort(ptr) { throw Error(read(ptr).toString()); },
    db_read(key) {
      const value = storage.get(read(key).toString('hex'));
      return value ? write(value) : 0;
    },
    db_write(key, value) {
      assert.notEqual(entry, 'query');
      storage.set(read(key).toString('hex'), read(value));
    },
    db_remove(key) {
      assert.notEqual(entry, 'query');
      storage.delete(read(key).toString('hex'));
    },
  };
  // The standard library imports other services even when a handler never uses them.
  for (const { name } of WebAssembly.Module.imports(module)) {
    host[name] ??= () => { throw Error('Unsupported host call: ' + name); };
  }
  const { exports: wasm } = new WebAssembly.Instance(module, { env: host });
  assert.equal(typeof wasm.interface_version_8, 'function');
  const pointers = [env, ...args].map(arg => write(Buffer.from(JSON.stringify(arg))));
  const result = JSON.parse(read(wasm[entry](...pointers)).toString());
  if ('error' in result) throw Error(result.error);
  if (entry === 'query') return JSON.parse(Buffer.from(result.ok, 'base64').toString());
  return result.ok;
}

export function deploy(module, sender, message, funds = [], accounts = {}, blockedRecipient) {
  let storage = new Map();
  let balances = new Map();
  const key = (address, denom) => JSON.stringify([address, denom]);
  for (const [address, coins] of Object.entries(accounts)) {
    for (const { denom, amount } of coins) balances.set(key(address, denom), BigInt(amount));
  }

  // The incoming funds, writes and all Bank sends commit together. A failure
  // anywhere, even on the last send, discards both temporary maps.
  function transaction(entry, sender, msg, funds) {
    const next = new Map(storage);
    const bank = new Map(balances);
    function send(from, to, coins) {
      if (to === blockedRecipient) throw Error('Bank rejected recipient');
      for (const { amount, denom } of coins) {
        const n = BigInt(amount);
        const debit = key(from, denom);
        const credit = key(to, denom);
        if (n <= 0n || (bank.get(debit) ?? 0n) < n) throw Error('Invalid bank transfer');
        bank.set(debit, bank.get(debit) - n);
        bank.set(credit, (bank.get(credit) ?? 0n) + n);
      }
    }
    send(sender, env.contract.address, funds);
    const response = invoke(module, next, entry, [{ sender, funds }, msg]);
    for (const { msg, reply_on } of response.messages) {
      assert.equal(reply_on, 'never', 'Replies are outside the simulator');
      assert(msg.bank?.send, 'Only Bank sends are supported');
      send(env.contract.address, msg.bank.send.to_address, msg.bank.send.amount);
    }
    storage = next;
    balances = bank;
    return response;
  }

  transaction('instantiate', sender, message, funds);
  return {
    execute: (sender, msg, funds = []) => transaction('execute', sender, msg, funds),
    query: msg => invoke(module, storage, 'query', [msg]),
    balance: (address, denom) => String(balances.get(key(address, denom)) ?? 0n),
  };
}
