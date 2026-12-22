import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inspect } from '../../packages/engine/program.ts';
import { modules, run, select } from './scenarios.mjs';

// Give the Wasm host an isolated catalog of the same bytes used for upload.
// The bundled catalog only contains examples and cannot load the DAO modules.
const read = path => readFileSync(new URL('.cache/contracts/' + path, import.meta.url));
const wasm = {};
const catalog = Object.entries(modules).map(([id, [project, name]]) => {
  const source = read(project + '/src/' + name + '.cws').toString();
  wasm[id] = read(project + '/build/' + id + '/contract.wasm');
  const sha256 = createHash('sha256').update(wasm[id]).digest('hex');
  const description = inspect(source.replace(/^import .*$/gm, line => ' '.repeat(line.length)));
  return { id, source, description, sha256 };
});
Bun.plugin({
  name: 'testnet-releases',
  setup(build) {
    // The example host disables the VM's iterators. DAO DAO reads CW4
    // snapshots through range queries, so wire both imports for this run.
    build.onLoad({ filter: /cwsimulate\/vm\.ts$/ }, ({ path }) => ({
      contents: readFileSync(path, 'utf8').replace(
        /(db_scan|db_next): unsupported,/g, '$1: vm.$1.bind(vm),'
      ),
      loader: 'ts',
    }));
    build.onLoad({ filter: /cwsimulate\/artifacts\/catalog\.json$/ }, () => ({
      contents: JSON.stringify(catalog), loader: 'json',
    }));
  },
});
const { Chain } = await import('../../packages/cwsimulate/chain.ts');
const [, , suite, sender = 'sender', left = 'uhuahua', right = 'uusdc'] = process.argv;
const assets = [left, right];
const chain = new Chain();
chain.account(sender, assets.map(denom => ({ denom, amount: '1000000' })));
const results = {};
const addresses = {};
function ok(result) {
  if (!result.ok) throw Error(result.error + JSON.stringify(result.trace.map(t=>[t.handler,t.error])));
  return result;
}
const query = (id, msg) => ok(chain.query(addresses[id], msg)).data;
for (const name of suite ? [suite] : ['basic', 'swap', 'dao']) {
  await run({
    sender,
    store: id => chain.storeCode(wasm[id]),
    create(id, code, msg) {
      return addresses[id] = ok(chain.instantiate(sender, code, msg)).address;
    },
    send: (id, msg, funds) => ok(chain.execute(sender, addresses[id], msg, funds)),
    child(id, address) { addresses[id] = address; },
    advance: () => chain.advanceBlock(),
    query,
    check(id, msg, expected, path = []) {
      const value = select(query(id, msg), path);
      assert.deepEqual(value, expected);
      results[id] = { msg, path, value };
    },
  }, name, assets);
  if (name === 'swap') assert.equal(chain.balance(sender, right), '636254');
}
console.log(JSON.stringify({ addresses, results }));
