import { experiments, sourceFor, type Factory } from './experiments';
import { settings } from '../../../../../packages/viz/blocks/experiment';

let panels: Factory;
self.onmessage = async ({ data: { base, id, values } }) => {
  try {
    panels ??= experiments(
      async (source) => {
        const path = source === 'dao-dao' ? 'ports/dao-dao.json' : 'simulate/' + source + '.json';
        const response = await fetch(new URL(path, base));
        if (!response.ok) throw Error('Missing simulation source');
        const { scenario, sources, chains } = await response.json();
        return chains ? { chains } : { scenario, sources };
      },
      async (bundle) => {
        const dir = new URL('studio/', base);
        const wasm = await import(/* @vite-ignore */ new URL('cwsimulate.js', dir).href);
        await Promise.all(
          bundle.scenario.wasm!.map(async (name, i) => {
            if ((await wasm.loadExample(name, dir)) !== bundle.sources[i])
              throw Error('Release source mismatch for ' + name);
          }),
        );
        return new wasm.Chain();
      },
    );
    const panel = (await panels(sourceFor(id)))[id];
    self.postMessage({ picture: panel.run(settings(panel, values)) });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
