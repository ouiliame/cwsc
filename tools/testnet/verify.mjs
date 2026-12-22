import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { code, directory, get, head, network, receipt } from './public.mjs';
import { select } from './scenarios.mjs';

const encoded = msg => encodeURIComponent(Buffer.from(JSON.stringify(msg)).toString('base64'));
function emitted(events, type, attributes) {
  return events.some(e => e.type === type && Object.entries(attributes).every(([key, value]) =>
    e.attributes.some(a => a.key === key && a.value === String(value))));
}

export async function verify({ chainId: id, source, sender, contracts, transactions }) {
  const net = network(id);
  assert.match(source, /^[0-9a-f]{40}$/);
  assert.ok(sender.startsWith(net.prefix + '1') && Object.keys(contracts).length);
  const latest = await head(id);
  const receipts = new Map();
  for (const tx of transactions) {
    assert.ok(!receipts.has(tx.hash));
    const result = await receipt(id, tx.hash, source, sender);
    assert.equal(result.height, tx.height);
    assert.ok(tx.height <= Number(latest.height));
    assert.equal(result.date, tx.date);
    const instance = contracts[tx.name];
    const { message, events } = result;
    if (tx.action === 'store') {
      assert.equal(message['@type'], '/cosmwasm.wasm.v1.MsgStoreCode');
      assert.ok(emitted(events, 'store_code', { code_id: instance.codeId }));
    } else if (tx.action === 'instantiate') {
      assert.equal(message['@type'], '/cosmwasm.wasm.v1.MsgInstantiateContract');
      assert.equal(message.code_id, String(instance.codeId));
      assert.equal(instance.instantiate, tx.hash);
    } else {
      assert.equal(tx.action, 'execute');
      assert.equal(message['@type'], '/cosmwasm.wasm.v1.MsgExecuteContract');
      assert.equal(message.contract, instance.address);
      assert.deepEqual(message.msg, tx.msg);
      assert.deepEqual(message.funds, tx.funds);
    }
    receipts.set(tx.hash, result);
  }
  assert.ok(transactions.some(t => t.action === 'execute'));
  for (const [name, contract] of Object.entries(contracts)) {
    const { address, codeId, sha256, instantiate, query } = contract;
    assert.ok(address.startsWith(net.prefix + '1'));
    assert.ok(transactions.some(tx => tx.action === 'store' && tx.name === name));
    assert.ok(transactions.some(tx => tx.hash === instantiate && tx.action === 'instantiate'));
    assert.ok(emitted(receipts.get(instantiate).events, 'instantiate',
      { _contract_address: address, code_id: codeId }));
    assert.deepEqual(await code(id, codeId), { sha256, creator: sender });
    const path = '/cosmwasm/wasm/v1/contract/' + encodeURIComponent(address);
    const info = await get(id, path);
    assert.equal(info.address, address);
    assert.equal(info.contract_info.code_id, String(codeId));
    assert.deepEqual(query.value, query.simulated);
    const current = await get(id, path + '/smart/' + encoded(query.msg));
    assert.deepEqual(select(current.data, query.path), query.value,
      'Current state differs from the recorded query for ' + name + '. Check later transactions.');
    console.log(id, name, codeId, address, sha256);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = readdirSync(directory).filter(name => name.endsWith('.json'));
  if (!files.length) throw Error('No testnet deployment receipts to verify');
  for (const file of files) {
    const data = JSON.parse(readFileSync(new URL(file, directory)));
    assert.equal(file, data.chainId + '.json');
    await verify(data);
  }
}
