import test from 'node:test';
import assert from 'node:assert/strict';
import { digest, memo, network, requireChain } from './public.mjs';
import { verify } from './verify.mjs';

test('unknown IDs and responses from a different chain fail closed', () => {
  for (const id of ['osmosis-1', 'chihuahua-1', 'coreum-mainnet-1', 'mantra-1', '__proto__', 'constructor', ''])
    assert.throws(() => network(id), /Refusing/);
  assert.throws(() => requireChain('osmo-test-5', 'osmosis-1'), /mismatch/);
  assert.throws(() => requireChain('woofnet-6', 'osmo-test-5'), /mismatch/);
});

test('public receipts bind the sender, code, instance, source and state', async t => {
  const chainId = 'woofnet-6';
  const sender = 'chihuahua1sender';
  const address = 'chihuahua1contract';
  const source = 'a'.repeat(40);
  const bytes = Buffer.from('test module');
  const sha256 = digest(bytes);
  const date = new Date(0).toISOString();
  const transactions = ['store', 'instantiate', 'execute'].map((action, i) => ({
    name: 'counter', action, hash: String(i + 1).repeat(64), height: i + 1, date,
  }));
  const msg = { increment: {} };
  Object.assign(transactions[2], { msg, funds: [] });
  const query = { msg: { count: {} }, value: 8, simulated: 8, path: [] };
  const counter = { codeId: 1, address, sha256, instantiate: transactions[1].hash, query };
  const log = { chainId, source, sender, contracts: { counter }, transactions };
  const result = { data: 8 };
  const stored = { data: bytes.toString('base64'), code_info: { creator: sender, code_id: '1', data_hash: sha256 } };
  const messages = [
    { '@type': '/cosmwasm.wasm.v1.MsgStoreCode', sender },
    { '@type': '/cosmwasm.wasm.v1.MsgInstantiateContract', sender, code_id: '1' },
    { '@type': '/cosmwasm.wasm.v1.MsgExecuteContract', sender, msg, funds: [], contract: address },
  ];
  const replies = transactions.map(({ hash, height }, i) => ({
    tx: { body: { messages: [messages[i]], memo: memo(source) } },
    tx_response: { txhash: hash, height, timestamp: date, code: 0, events: [{
      type: ['store_code', 'instantiate', 'execute'][i],
      attributes: [{ key: 'code_id', value: '1' }, { key: '_contract_address', value: address }],
    }] },
  }));
  t.mock.method(globalThis, 'fetch', async url => {
    assert.ok(url.startsWith(network(chainId).rest + '/'));
    if (url.endsWith('/latest')) return Response.json({ block: { header: { chain_id: chainId, height: '3' } } });
    if (url.endsWith('/code/1')) return Response.json(stored);
    if (url.endsWith('/' + address)) return Response.json({ address, contract_info: { code_id: '1' } });
    if (url.endsWith('/smart/eyJjb3VudCI6e319')) return Response.json(result);
    return Response.json(replies[transactions.findIndex(tx => url.endsWith('/' + tx.hash))]);
  });
  await verify(log);
  await assert.rejects(verify({ ...log, source: 'b'.repeat(40) }));
  await assert.rejects(verify({ ...log, sender: sender + '1' }));
  for (const [obj, key, value] of [
    [counter, 'codeId', 2], [counter, 'address', sender], [counter, 'sha256', '0'.repeat(64)],
    [stored, 'data', 'AA=='], [result, 'data', 9], [transactions[1], 'height', 1],
    [transactions[0], 'date', ''], [replies[2].tx_response, 'code', 3], [replies[1].tx_response, 'events', []],
  ]) {
    const saved = obj[key];
    obj[key] = value;
    await assert.rejects(verify(log));
    obj[key] = saved;
  }
});

test('faucet requests carry only an address and stop at manual checks', async t => {
  const { fund } = await import('./account.mjs');
  const calls = [];
  let challenge = true;
  t.mock.method(console, 'log', () => {});
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const [chain] = ['coreum-testnet-1', 'woofnet-6', 'mantra-dukong-1'].filter(id =>
      [network(id).rest, network(id).claim, network(id).faucet].some(base => url.startsWith(base)));
    assert.ok(chain);
    if (url.endsWith('/latest')) return Response.json({ block: { header: { chain_id: chain } } });
    if (url.endsWith('/config.json')) return Response.json({
      blockchains: [chain], difficulty: 0, siteKey: challenge, web2enabled: true,
    });
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.deepEqual(JSON.parse(init.body), { address: 'example' });
    calls.push(chain);
    return Response.json({});
  });
  await fund('osmo-test-5', 'example');
  await assert.rejects(fund('mantra-dukong-1', 'example'), /Manual/);
  assert.equal(calls.length, 0);
  challenge = false;
  const expected = ['coreum-testnet-1', 'woofnet-6', 'mantra-dukong-1'];
  for (const id of expected) await fund(id, 'example');
  assert.deepEqual(calls, expected);
});
