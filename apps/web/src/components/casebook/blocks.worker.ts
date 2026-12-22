import { Chain } from '../../generated/engine.mjs';
import { laboratory, type Diagram, type Inputs } from '../../../../../packages/viz/blocks/astroport';
import type { Bundle } from '../../../../../packages/viz';

async function start(base: string) {
  async function scenario(id: string): Promise<Bundle> {
    const response = await fetch(new URL('astroport-' + id + '.json', base));
    if (!response.ok) throw Error('Cannot load Astroport ' + id);
    const { scenario, sources } = await response.json();
    return { scenario, sources };
  }
  const [route, rewards] = await Promise.all([scenario('route'), scenario('rewards')]);
  return laboratory(() => new Chain(), route, rewards);
}
let engine: ReturnType<typeof start> | undefined;
self.onmessage = async ({ data }: { data: { id: Diagram; values: Inputs; base: string } }) => {
  try {
    engine ??= start(data.base);
    const run = await engine;
    self.postMessage({ reading: run(data.id, data.values) });
  } catch (error) {
    engine = undefined;
    self.postMessage({ error: String(error) });
  }
};
