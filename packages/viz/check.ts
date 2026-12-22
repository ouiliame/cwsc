import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Chain } from '../engine';
import * as wasm from '../cwsimulate';
import { Recorder, type Bundle } from './index';
import { load, catalog } from './catalog';
export const root = resolve(import.meta.dir, '../..');

export function recorder(bundle: Bundle) {
  const ids = bundle.scenario.wasm;
  ids?.forEach((id, i) => {
    const bytes = readFileSync(resolve(root, 'packages/cwsimulate/artifacts', id + '.wasm'));
    if (wasm.registerExample(bytes, id) !== bundle.sources[i])
      throw Error('Release source mismatch for ' + id);
  });
  return new Recorder(ids ? new wasm.Chain() : new Chain(), bundle);
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  for (const bundle of args.length
    ? args.map((file) => load(root, resolve(file)))
    : catalog(root)) {
    const { scenario } = bundle;
    console.log(scenario.id);
    const run = recorder(bundle).run();
    for (const { tx, values } of run.frames)
      console.log(tx.block.height, tx.sender, tx.error ?? 'ok', JSON.stringify(values));
  }
}
