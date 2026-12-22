import { stamp } from './mark';
import { resolve } from 'node:path';
import { Chain } from '../../generated/engine.mjs';
import { load } from '../../../../../packages/viz/catalog';
import {
  laboratory,
  readInputs,
  type Diagram,
  type Reading,
} from '../../../../../packages/viz/blocks/astroport';
import { figure } from '../../../../../packages/viz/blocks/figures';

const port = '../../contracts/ports/amm/astroport/';
const defaults = new Map<Diagram, Reading>();
let run: ReturnType<typeof laboratory>;

export function initial(id: Diagram) {
  run ??= laboratory(
    () => new Chain(),
    load(resolve('../..'), port + 'scenario.json'),
    load(resolve('../..'), port + 'rewards.scenario.json'),
  );
  const values = readInputs(id, new URLSearchParams());
  if (id === 'route') {
    // Use the first receipt itself as the passing boundary. The next
    // simulation can now reject an order short by precisely one unit.
    const opening = defaults.get('machine') ?? run('machine', readInputs('machine', new URLSearchParams()));
    if (opening.kind !== 'route') throw Error('Missing router receipt');
    values.minimum = Number(opening.payout);
  }
  const reading = defaults.get(id) ?? run(id, values);
  defaults.set(id, reading);
  const f = figure(id, reading);
  return { values, reading, ...f, svg: stamp(f.svg) };
}
