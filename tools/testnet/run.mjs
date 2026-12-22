import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm';
import { GasPrice } from '@cosmjs/stargate';
import { account, fund } from './account.mjs';
import { code, digest, directory, get, head, memo, network, receipt, requireChain } from './public.mjs';
import { modules, run, select } from './scenarios.mjs';

const [, , command, id, suite = 'basic'] = process.argv;
const net = network(id);
const root = new URL('../../', import.meta.url);
const cache = new URL('.cache/', import.meta.url);
const record = new URL(id + '.json', directory);

async function deploy(sender, signer) {
  const source = readFileSync(new URL('source', cache), 'utf8').trim();
  assert.match(source, /^[a-f0-9]{40}$/, 'Run build.sh first');
  execFileSync('sha256sum', ['-c', 'tools/testnet/.cache/hashes'], { cwd: root });
  const assets = net.assets ?? [];
  if (suite === 'swap' && !assets.length) throw Error('Swap requires two faucet assets');
  if (!['basic', 'swap', 'dao'].includes(suite)) throw Error('Unknown suite');
  const sim = JSON.parse(execFileSync('bun', ['tools/testnet/simulate.mjs', suite, sender, ...assets],
    { cwd: root, encoding: 'utf8' }));
  const log = existsSync(record) ? JSON.parse(readFileSync(record)) : {
    chainId: id, source, sender, contracts: {}, transactions: [],
  };
  requireChain(id, log.chainId);
  assert.equal(log.source, source);
  assert.equal(log.sender, sender);
  const contracts = log.contracts;
  for (const name of Object.keys(sim.results)) {
    if (contracts[name]) throw Error('Already recorded ' + name);
  }
  await head(id);
  const { params } = await get(id, '/cosmwasm/wasm/v1/codes/params');
  assert.equal(params.code_upload_access.permission, 'Everybody');
  assert.equal(params.instantiate_default_permission, 'Everybody');
  const gasPrice = GasPrice.fromString(net.gas);
  if (id === 'woofnet-6') {
    // The consensus fee floor overrides the node's minimum gas price.
    const { params } = await get(id, '/chihuahua/feeburn/params');
    const floor = params.min_gas_prices.find(c => c.denom === gasPrice.denom);
    assert.equal(Number(floor.amount), Number(gasPrice.amount.toString()));
  }
  const client = await SigningCosmWasmClient.connectWithSigner(net.rpc, signer, { gasPrice });
  const preview = new URL(id + '.partial.json', cache);
  if (existsSync(preview)) throw Error('Inspect previous partial receipts before continuing');
  const save = () => writeFileSync(preview, JSON.stringify(log, null, 2) + '\n');
  const note = memo(source);
  async function recordTx(action, name, result) {
    const tx = { action, name, hash: result.transactionHash, height: result.height };
    log.transactions.push(tx);
    console.log(action, name, tx.hash, tx.height);
    save();
    const confirmed = await receipt(id, tx.hash, source, sender);
    assert.equal(confirmed.height, tx.height);
    tx.date = confirmed.date;
    save();
    return tx;
  }
  let creation;
  const query = (name, msg) => client.queryContractSmart(contracts[name].address, msg);
  try {
    requireChain(id, await client.getChainId());
    const balance = async denom => BigInt((await client.getBalance(sender, denom)).amount);
    assert.ok(await balance(gasPrice.denom) > 0n, 'Fund the testnet address first');
    const before = suite === 'swap' ? await balance(assets[1]) : 0n;
    if (suite === 'swap') assert.ok(before >= 400000n, 'Missing second faucet token');
    await run({
      sender, query,
      async store(name) {
        const bytes = readFileSync(new URL('contracts/' + modules[name][0] + '/build/' + name + '/contract.wasm', cache));
        const sha256 = digest(bytes);
        const result = await client.upload(sender, bytes, 1.6, note);
        const codeId = result.codeId;
        contracts[name] = { codeId, sha256 };
        await recordTx('store', name, result);
        assert.deepEqual(await code(id, codeId), { creator: sender, sha256 });
        return codeId;
      },
      async create(name, codeId, msg) {
        const result = await client.instantiate(sender, codeId, msg, 'CWScript ' + name, 1.6, { memo: note });
        contracts[name].address = result.contractAddress;
        creation = await recordTx('instantiate', name, result);
        contracts[name].instantiate = creation.hash;
        return result.contractAddress;
      },
      child(name, address) {
        contracts[name].address = address;
        contracts[name].instantiate = creation.hash;
        save();
      },
      async advance() {
        for (let i = 0; i < 30; i++) {
          if (await client.getHeight() > creation.height) return;
          await pause(1000);
        }
        throw Error('No block after group creation');
      },
      async send(name, msg, funds = []) {
        const result = await client.execute(sender, contracts[name].address, msg, 1.6, note, funds);
        const tx = await recordTx('execute', name, result);
        tx.msg = msg;
        tx.funds = funds;
        save();
      },
      async check(name, msg, expected, path = []) {
        const simulated = sim.results[name];
        const local = name === 'group-voting' && simulated.value === sim.addresses['dao-core']
          ? contracts['dao-core'].address : simulated.value;
        assert.deepEqual(local, expected);
        const value = select(await query(name, msg), path);
        contracts[name].query = { msg, path, value, simulated: local };
        save();
        assert.deepEqual(value, local, 'CWSimulate mismatch for ' + name);
      },
    }, suite, assets);
    if (suite === 'swap') {
      const payout = (await balance(assets[1])) - before + 400000n;
      assert.equal(payout, 36254n, 'CWSimulate swap payout mismatch');
    }
    save();
    renameSync(preview, record);
  } finally {
    client.disconnect();
  }
}

if (command === 'status') {
  const { height, time } = await head(id);
  const { params } = await get(id, '/cosmwasm/wasm/v1/codes/params');
  console.log(id, height, time, params.code_upload_access.permission, params.instantiate_default_permission);
} else if (['address', 'fund', 'deploy'].includes(command)) {
  const { address, signer } = await account(id);
  if (command === 'address') console.log(address);
  if (command === 'fund') await fund(id, address);
  if (command === 'deploy') await deploy(address, signer);
} else throw Error('Expected status, address, fund or deploy');
