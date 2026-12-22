import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { load } from '../../../../../packages/viz/catalog';
import { experiments, sources } from './experiments';

export const panels = experiments(
  async (source) => {
    const file = resolve('../..', sources[source]);
    return source === 'dao-dao' ? JSON.parse(readFileSync(file, 'utf8')) : load(resolve('../..'), file);
  },
  async (bundle) => {
    const dir = resolve('../../packages/cwsimulate/dist');
    const url = pathToFileURL(resolve(dir, 'cwsimulate.js')).href;
    const wasm = await import(/* @vite-ignore */ url);
    bundle.scenario.wasm!.forEach((id, i) => {
      const bytes = readFileSync(resolve(dir, 'artifacts', id + '.wasm'));
      if (wasm.registerExample(bytes, id) !== bundle.sources[i])
        throw Error('Release source mismatch for ' + id);
    });
    return new wasm.Chain();
  },
);
