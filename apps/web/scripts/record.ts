import assert from 'node:assert/strict';
import { Chain } from '../../../packages/engine';
import { catalog } from '../../../packages/viz/catalog';
import { recorder, root } from '../../../packages/viz/check';
import { defaults } from '../../../packages/viz';
import session from '../../../contracts/ports/dao-dao/dao-dao.cwfiddle.json';
import { workshop as voteHistory } from '../src/components/ports/history.mjs';
import { receipt, workshop } from '../src/components/casebook/history';
import { studies } from '../src/components/casebook/cases';

const receipts: Record<string, unknown[]> = {};
const plots: Record<string, boolean[]> = {};
const failed: Record<string, number[]> = {
  terraswap:[4], 'atomic-swap':[3,5], counter:[3],
  'fixed-multisig':[3,5], 'group-hooks':[4,6], 'staking-shares':[8], 'liquid-hub':[8],
  'linear-stream':[2,4], 'lottery-tickets':[3,6,9], 'nft-escrow':[4,6], 'mirror-mint':[3,5],
  'name-resolver':[5,7], 'mars-credit':[14],
};
const frames = voteHistory(session);
const vote = workshop(Chain.importJSON(session.chains[session.selected].log));
receipts['dao-dao'] = studies['dao-dao'].trials.map(vote);
plots['dao-dao'] = session.expected.accepted;
await Bun.write('.cache/site-public/generated/dao-dao.history.json', JSON.stringify({ frames }));

for (const bundle of catalog(root)) {
  const { scenario } = bundle;
  const { id, steps } = scenario;
  const player = recorder(bundle);
  const history = player.run();
  const saved = JSON.stringify(history);
  const decoded = JSON.parse(saved);
  assert.equal(decoded.frames.length, steps.length);
  assert.equal(JSON.stringify(decoded), saved);
  const rejected = history.frames.flatMap(({tx}, i) => tx.ok ? [] : [i+1]);
  assert(history.frames.every((f,i) => f.tx.block.height === i+1), id);
  for (const [i, frame] of history.frames.entries()) if (!frame.tx.ok) {
    assert.deepEqual(frame.contracts, history.frames[i-1].contracts, id + ' storage rollback');
    assert.deepEqual(frame.accounts, history.frames[i-1].accounts, id + ' balance rollback');
  }
  plots[id] = history.frames.map(({tx}) => tx.ok);
  assert.deepEqual(rejected, failed[id] ?? [], id);
  await Bun.write('src/generated/' + id + '.history.json', saved);
  const study = studies[id];
  if (study) {
    receipts[id] = study.trials.map(({ step, controls }) => {
      const { frames } = player.run({ ...defaults(scenario), ...controls });
      const { tx, contracts, values } = frames[step-1];
      const select = (v: typeof values) => Object.fromEntries((study.metrics ?? Object.keys(v)).map(k => {
        assert(Object.hasOwn(v,k), id + '/' + k);
        return [k, v[k]];
      }));
      return receipt(tx, contracts, select(frames[step-2].values), select(values));
    });
  }
}
assert.deepEqual(Object.keys(receipts).sort(), Object.keys(studies).sort());
await Bun.write('src/generated/receipts.json', JSON.stringify(receipts));
await Bun.write('src/generated/plots.json', JSON.stringify(plots));
