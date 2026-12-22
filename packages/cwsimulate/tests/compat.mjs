import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { Chain as Interpreter } from '../../engine/index.ts';
import { Chain as Wasm, registerExample } from '../dist/cwsimulate.js';
import { exercise } from './scenarios.mjs';

// The interpreter accepts single-file contracts. The TerraSwap market also
// needs a type import, so those three modules run in the Wasm suite only.
const sources = {};
for (const id of ['counter', 'atomic-swap', 'cw20', 'cw721', 'inheritance']) {
  sources[id] = registerExample(
    readFileSync(new URL('../artifacts/' + id + '.wasm', import.meta.url))
  );
}
const a = exercise(Wasm, sources, undefined, false);
const b = exercise(Interpreter, sources, undefined, false);
function compare(chain) {
  assert.deepEqual(chain.accounts, a.accounts);
  assert.deepEqual(chain.contracts, a.contracts);
  assert.deepEqual(chain.codes, a.codes);
  assert.deepEqual(chain.block, a.block);
  // The interpreter steps through statements. The VM sees entry points.
  const receipts = (c) => c.transactions.map(({ trace, span, ...receipt }) => receipt);
  assert.deepEqual(receipts(chain), receipts(a));
}
compare(b);
compare(Interpreter.importJSON(a.exportJSON()));
compare(Wasm.importJSON(b.exportJSON()));
console.log(
  'Both backends agree on',
  a.transactions.length,
  'transactions including failures and session replay.'
);
