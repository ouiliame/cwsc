// Record the gallery's resolved messages so native tests replay the slider settings exactly.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Chain } from '../../../../packages/engine';
import { Recorder, defaults } from '../../../../packages/viz';
import { load } from '../../../../packages/viz/catalog';

const here = resolve(import.meta.dir, '..');
const root = resolve(here, '../../..');
const observations = {
  cw3: [
    [
      { threshold: {} },
      { proposal: { proposal_id: 1 } },
      { vote: { proposal_id: 1, voter: 'bob' } },
    ],
  ],
  cw4: [
    [{ list_members: {} }, { hooks: {} }, { member: { addr: 'else', at_height: 5 } }],
    [{ last: {} }],
  ],
  'cw20-stake': [
    [{ balance: { address: 'alice' } }, { balance: { address: 'bob' } }],
    [{ total_staked_at_height: {} }, { staked_value: { address: 'bob' } }],
  ],
  market: [
    [{ owner_of: { token_id: '1' } }],
    [{ all_offers: {} }, { get_count: {} }, { get_fee: {} }],
  ],
  lottery: [[{ combination: { lottery_id: 1, address: 'addr0000' } }]],
  mirror: [[{ token_info: {} }]],
  hub: [[{ balance: { address: 'user_3' } }, { token_info: {} }]],
  stream: [[{ total_to_vest: {} }]],
  names: [
    [{ admin: {} }],
    [
      { admin: {} },
      { config: {} },
      { addresses: { name: 'alice' } },
      { addresses: { name: 'annex' } },
      { address: { name: 'alice', bech32_prefix: 'cosmos' } },
      { address: { name: 'alice', bech32_prefix: 'juno' } },
      { primary_name: { address: 'cosmos1cyyzpxplxdzkeea7kwsydadg87357qnalx9dqz' } },
      { primary_name: { address: 'juno1d2kh2xaen7c0zv3h7qnmghhwhsmmassqffq35s' } },
    ],
  ],
};

function failures(port: string, controls: Record<string, number>) {
  switch (port) {
    case 'cw3':
      return [3, controls.amount > 12 ? 5 : 7];
    case 'cw4':
      return [4, 6];
    case 'cw20-stake':
      return [8];
    case 'hub':
      return [8];
    case 'stream':
      return controls.amount > 14285714 ? [2, 4] : [4];
    case 'lottery':
      return [3, 6, 9];
    case 'market':
      return [4, controls.bid < 1000 ? 5 : 6];
    case 'mirror':
      return [3, 5];
    case 'names':
      return [5, 7];
    default:
      throw Error(port);
  }
}

for (const [port, queries] of Object.entries(observations)) {
  const bundle = load(root, join(here, port, 'scenario.json'));
  const { scenario } = bundle;
  const settings = [defaults(scenario)];
  for (const [key, slider] of Object.entries(scenario.parameters ?? {})) {
    for (let n = slider.min; n <= slider.max; n += slider.step)
      if (n !== slider.value) settings.push({ ...settings[0], [key]: n });
  }

  const cases = settings.map((controls) => {
    const chain = new Chain();
    const frames = new Recorder(chain, bundle).run(controls).frames;
    const errors = frames.flatMap(({ tx }, i) => (tx.ok ? [] : [i + 1]));
    assert.deepEqual(errors, failures(port, controls), port + ' ' + frames.map((f) => f.tx.error));
    if (port === 'cw3') {
      assert.equal(frames.at(-1)!.values.Printer, String(controls.amount));
    }
    if (port === 'market') {
      const price = controls.bid < 1000 ? 0 : controls.bid;
      const fee = price / 50;
      const final = frames.at(-1)!.values;
      assert.equal(final.Buyer, String(1500 - price));
      assert.equal(final.Seller, String(1000 + price - fee));
      assert.equal(final.Fees, String(fee));
    }
    if (port === 'cw20-stake') {
      const bob = Math.floor((100 * 100) / (100 + controls.reward));
      assert.equal(frames[7].values['Bob’s shares'], String(bob));
      const payout = Math.floor((25 * (290 + controls.reward)) / (100 + bob));
      assert.equal(frames.at(-1)!.values['Bob’s wallet'], String(payout));
    }

    // Check the historical test vectors independently of agreement between engines.
    if (controls === settings[0]) {
      if (port === 'mirror') {
        chain.restore(frames[3].tx.position);
        assert.deepEqual(chain.query('contract1', { position: { position_idx: '1' } }).data, {
          idx: '1',
          owner: 'alice',
          is_short: false,
          collateral: { info: { native_token: { denom: 'uusd' } }, amount: '1000000' },
          asset: { info: { token: { contract_addr: 'contract0' } }, amount: '666666' },
        });
      }
      if (port === 'stream') {
        assert.equal(frames[1].values.Available, '14285714');
        assert.equal(frames[2].values.Paid, '28571428');
      }
      if (port === 'cw20-stake') {
        assert.equal(frames[6].values['Bob’s shares'], '0');
        assert.equal(frames[7].values['Bob’s shares'], '50');
        assert.equal(frames[8].values['Pool tokens'], '390');
        assert.equal(frames[9].values['Bob’s wallet'], '65');
      }
    }
    const steps = frames.map(({ tx, values, contracts, accounts }, i) => {
      chain.restore(tx.position);
      const checks = [];
      for (const { address, codeId } of contracts) {
        const messages: object[] = [...(queries[codeId - 1] ?? [])];
        for (const metric of Object.values(scenario.metrics ?? {}))
          if (metric.address === address && 'query' in metric) messages.push(metric.query);
        for (const query of messages) {
          const result = chain.query(address, query);
          checks.push({ address, query, ok: result.ok, data: result.data });
        }
      }
      const step = scenario.steps[i];
      return {
        kind: tx.kind,
        sender: tx.sender,
        msg: tx.msg,
        funds: tx.funds,
        block: tx.block,
        ok: tx.ok,
        ...('code' in step ? { code: step.code } : { address: step.address }),
        accounts,
        checks,
        values,
      };
    });
    return { controls, actors: scenario.actors, steps };
  });
  const directory = join(here, port, 'build');
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'replay.json'), JSON.stringify(cases));
  console.log(scenario.id, settings.length, 'runs,', scenario.steps.length, 'steps each');
}
