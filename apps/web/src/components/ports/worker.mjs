import { Chain } from '@cwscript/engine';
import { Recorder } from '../../../../../packages/viz/index';
import { start } from './mocks.mjs';

import { summarize } from './receipt.mjs';

let live;
self.onmessage = ({ data }) => {
  try {
    if (data.bundle) {
      const { frames } = new Recorder(new Chain(), data.bundle).run(data.values);
      return self.postMessage({ frames: summarize(frames, data.bundle.scenario) });
    }
    // Keep the last working instance if a source edit fails to compile.
    const instance = data.id ? start(data.id, data.source) : live;
    if (!instance) throw Error('Restart to restore the local instance.');
    const { source, actions, sender } = instance;
    const defaults = actions.find(a => a.name === data.first);
    const action = data.action ?? [data.first, sender, defaults?.input, defaults?.funds];
    if (!actions.some(a => a.name === action[0])) throw Error('Handler missing from this contract.');
    const outcome = instance.run(...action);
    live = instance;
    self.postMessage({ source, actions, sender:action[1], handler:action[0], ...outcome });
  } catch (error) {
    const where = error.span ? 'Line ' + error.span.line + ' · ' : '';
    self.postMessage({ problem: where + error.message });
  }
};
