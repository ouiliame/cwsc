import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import networks from './networks.json' with { type: 'json' };

export function network(id) {
  if (!Object.hasOwn(networks, id)) throw Error('Refusing unknown chain ID');
  return networks[id];
}

export function requireChain(id, actual) {
  network(id);
  assert.equal(actual, id, 'Testnet ID mismatch');
}

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const directory = new URL('../../contracts/deployments/', import.meta.url);
export const memo = commit => 'CWScript ' + commit;
export async function get(id, path) {
  const response = await fetch(network(id).rest + path, {
    redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error(id + ' HTTP ' + response.status + ' ' + path);
  return response.json();
}
export async function head(id) {
  const { block } = await get(id, '/cosmos/base/tendermint/v1beta1/blocks/latest');
  requireChain(id, block.header.chain_id);
  return block.header;
}
export async function code(id, codeId) {
  const { code_info, data } = await get(id, '/cosmwasm/wasm/v1/code/' + codeId);
  assert.equal(code_info.code_id, String(codeId));
  const sha256 = digest(Buffer.from(data, 'base64'));
  assert.equal(code_info.data_hash.toLowerCase(), sha256);
  return { sha256, creator: code_info.creator };
}
export async function receipt(id, hash, source, sender) {
  assert.match(hash, /^[A-F0-9]{64}$/);
  const { tx, tx_response: result } = await get(id, '/cosmos/tx/v1beta1/txs/' + hash);
  assert.equal(result.txhash, hash);
  assert.equal(result.code, 0);
  assert.equal(tx.body.memo, memo(source));
  assert.equal(tx.body.messages.length, 1);
  assert.equal(tx.body.messages[0].sender, sender);
  assert.ok(Number(result.height) > 0 && Number.isFinite(Date.parse(result.timestamp)));
  return { height: Number(result.height), date: result.timestamp, hash,
    events: result.events, message: tx.body.messages[0] };
}
