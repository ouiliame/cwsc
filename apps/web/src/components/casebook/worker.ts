import { Chain } from '../../generated/engine.mjs';
import { Recorder, defaults, type Bundle, type Engine } from '../../../../../packages/viz';
import type { Trial } from './cases';
import { receipt } from './history';

async function prepare(url: string, metrics?: string[]) {
  const response = await fetch(url);
  if (!response.ok) throw Error('Scenario unavailable');
  const data = await response.json();
  const bundle: Bundle = data;
  const { scenario } = bundle;
  if (metrics) {
    scenario.metrics = Object.fromEntries(
      metrics.map((key) => {
        const metric = scenario.metrics?.[key];
        if (!metric) throw Error('Missing measurement ' + key);
        return [key, metric];
      }),
    );
  }
  const recorder = new Recorder(new Chain() as Engine, bundle);
  return ({ step, controls }: Trial) => {
    const { frames } = recorder.run({ ...defaults(scenario), ...controls });
    const { tx, contracts, values } = frames[step - 1];
    return receipt(tx, contracts, frames[step - 2].values, values);
  };
}

let run: Awaited<ReturnType<typeof prepare>> | undefined;
self.onmessage = async ({ data }) => {
  try {
    run ??= await prepare(data.url, data.metrics);
    self.postMessage(run(data.trial));
  } catch (error) {
    self.postMessage({ failure: String(error) });
  }
};
