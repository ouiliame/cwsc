import { Recorder, type Bundle, type Engine } from '../../../../../packages/viz';

import { type Run, type Controls, type Metric } from '../../../../../packages/viz';

export type RecordedBundle = Bundle & { history: Run };
export type Playback = Pick<Recorder, 'run' | 'series'>;

// Keep one live chain per branch. Browsing a recording never instantiates a
// contract. A new query needs the chain positioned at the displayed inputs.
export async function backend(bundle: RecordedBundle, directory: URL) {
  const make = await engine(bundle, directory);
  return (): Playback => {
    let live: Recorder | undefined;
    let current = bundle.history;
    return {
      run(values: Controls = bundle.history.controls) {
        current = Object.keys(bundle.history.controls).every(k => values[k] === bundle.history.controls[k])
          ? bundle.history : (live ??= make()).run(values);
        return current;
      },
      series(metric: Metric) {
        (live ??= make()).run(current.controls);
        return live.series(metric);
      },
    };
  };
}

async function engine(bundle: Bundle, directory: URL) {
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
