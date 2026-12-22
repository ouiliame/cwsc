import { Recorder, type Bundle, type Engine } from '../../../../../packages/viz';

export async function backend(bundle: Bundle, directory: URL) {
  const ids = bundle.scenario.wasm;
  if (ids) {
    const api = await import(/* @vite-ignore */ new URL('cwsimulate.js', directory).href);
    await Promise.all(
      ids.map(async (id, i) => {
        const source = await api.loadExample(id, directory);
        if (source !== bundle.sources[i])
          throw Error('The source and compiled release differ for ' + id + '.');
      })
    );
    return () => new Recorder(new api.Chain(), bundle);
  }
  const { Chain } = await import('../../generated/engine.mjs');
  return () => new Recorder(new Chain() as Engine, bundle);
}
