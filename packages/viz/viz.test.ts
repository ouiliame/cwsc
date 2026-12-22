import { expect, test } from 'bun:test';
import { catalog } from './catalog';
import { recorder, root } from './check';
import { figure, table } from './figures';
import { balances, defaults, sequence, storage, transfers, type Bundle, type View } from './index';

const bundles = catalog(root);
function fixture(id: string) {
  return bundles.find((b) => b.scenario.id === id)!;
}
test('TerraSwap records child replies in return order and failed swaps move no coins', () => {
  const runtime = recorder(fixture('terraswap'));
  const initial = runtime.run();
  const [, created, funded, rejected, trade] = initial.frames;
  expect(
    sequence(created.tx)
      .filter((c) => c.kind === 'reply')
      .map((c) => [c.depth, c.from, c.to, c.handler])
  ).toEqual([
    [2, 'contract2', 'contract1', 'register_token'],
    [1, 'contract1', 'contract0', 'register_pair'],
  ]);
  expect(rejected.tx.error).toBe('Slippage');
  expect(rejected.contracts).toEqual(funded.contracts);
  expect(rejected.accounts).toEqual(funded.accounts);
  expect(transfers(rejected)).toEqual([]);
  expect(transfers(trade).map((e) => [e.from, e.to, e.amount])).toEqual([
    ['bob', 'contract1', '25000'],
    ['contract1', 'bob', '79760'],
  ]);
  expect(trade.values['Pool · ubbb']).toBe('320240');
  const branch = runtime.run({ offer: 10000 });
  expect(branch.frames[2]).toBe(funded);
  expect(branch.frames[3]).not.toBe(rejected);
  expect(branch.frames[4].values['Bob · ubbb']).toBe('36254');
  expect(balances(initial)['bob · ubbb']).toEqual(['0', '0', '0', '0', '79760']);
  expect(
    runtime.series({ address: 'contract1', query: { pool: {} }, path: 'assets.1.amount' })
  ).toEqual([null, '0', '400000', '400000', '363746']);
  expect(runtime.run()).toEqual(initial);
});

test('A direct bank send produces exactly one transfer and a rejected refund preserves the deposit', () => {
  const bundle = structuredClone(fixture('atomic-swap'));
  bundle.scenario.steps.push({
    label: 'Pay owner',
    sender: 'alice',
    address: 'owner',
    funds: [{ denom: 'uatom', amount: '10' }],
  });
  const [, deposit, rejected, refund, repeated, send] = recorder(bundle).run().frames;
  expect(transfers(deposit)[0].amount).toBe('37');
  expect(rejected.tx.error).toBe('Unauthorized');
  expect(storage(rejected, deposit).every((row) => row.change === 'unchanged')).toBe(true);
  expect(storage(refund, rejected).find((row) => row.key === 'cache')?.change).toBe('removed');
  expect(repeated.tx.error).toBe('NoDeposit');
  expect(transfers(refund)).toHaveLength(1);
  expect(transfers(send)).toHaveLength(1);
});

test('A numeric query reads its own block, including a failed burn, and preserves the active branch', () => {
  const engine = recorder(fixture('cw20'));
  const run = engine.run();
  const supply = { address: 'contract0', query: { token_info: {} }, path: 'total_supply' };
  expect(engine.series(supply)).toEqual(['100', '100', '100', '120', '110']);
  expect(engine.series({ ...supply, path: 'symbol' })).toEqual([null, null, null, null, null]);
  expect(run.frames.flatMap(transfers).map((e) => e.amount)).toEqual(['45', '15', '20', '10']);
  const failed = engine.run({ amount: 5, burn: 40 });
  expect(failed.frames.at(-1)?.tx.error).toBe('InsufficientFunds');
  expect(engine.series(supply)).toEqual(['100', '100', '100', '120', '120']);
  expect(run.frames.at(-1)?.values['Bob · INK']).toBe('40');
});

test('Interpreter models read per-account health and weighted ballots from contract queries', () => {
  const health = recorder(fixture('loans'));
  expect(health.run().frames[4].values['Carol · %']).toBe('76');
  expect(health.run({ price: 12 }).frames[4].values['Carol · %']).toBe('115');
  const votes = recorder(fixture('ballot'));
  expect(votes.run().frames[4].values).toEqual({ Yes: '58', No: '30', Abstain: '12' });
  expect(votes.run({ power: 72 }).frames[4].values.No).toBe('72');
});

test('Large wire values survive display and missing readings stay absent', () => {
  const bundle: Bundle = {
    scenario: {
      id: 'wide',
      title: 'Wide',
      description: 'Wide number',
      sources: ['Wide.cws'],
      actors: { owner: [] },
      steps: [
        { sender: 'owner', label: 'Create', code: 1, msg: { start: '900719925474099312345' } },
      ],
    },
    sources: [
      'contract Wide { state { value: U128 } #instantiate(start: U128) { $state.value = start; } query #value() -> U128 { return $state.value; } }',
    ],
  };
  const engine = recorder(bundle);
  const run = engine.run();
  const values = engine.series({ address: 'contract0', query: { value: {} } });
  const html = table(figure(bundle.scenario, run, 0, 'chart', 350, '<value>', values));
  expect(html).toContain('900719925474099312345');
  expect(html).toContain('&lt;value&gt;');
});

for (const b of bundles) {
  test(b.scenario.id + ' renders its recorded steps and tables at phone width', () => {
    const engine = recorder(b);
    const s = b.scenario;
    const views = new Set<View>(['chart', 'flow', 'messages', 'storage', s.view ?? 'storage']);
    const run = engine.run();
    expect(run.frames[0].tx.ok).toBe(true);
    for (const [i, frame] of run.frames.entries()) {
      expect(frame.tx.block.height).toBe(i + 1);
      for (const view of views) {
        const metric = Object.keys(s.metrics ?? {})[0];
        const f = figure(
          s,
          run,
          i,
          view,
          324,
          metric ?? 'Value',
          run.frames.map((frame) => frame.values[metric] ?? null)
        );
        expect(f.html).not.toMatch(/NaN|Infinity|undefined/);
        expect(table(f)).toContain('<caption>');
      }
    }
    for (const [key, p] of Object.entries(s.parameters ?? {})) {
      for (const n of [p.min, p.min + Math.floor((p.max - p.min) / p.step) * p.step]) {
        const settings = { ...defaults(s), [key]: n };
        expect(engine.run(settings)).toEqual(recorder(b).run(settings));
      }
    }
    // Each slider limit replays the whole scenario twice. The AMM routes need several seconds.
  }, 60_000);
}

test('Only delivered child messages move attached funds, even if the parent handles a failure', () => {
  const bundle: Bundle = {
    scenario: {
      id: 'funds',
      title: 'Forwarding',
      description: 'Child messages',
      sources: ['Forward.cws', 'Accept.cws'],
      actors: { alice: [{ denom: 'uink', amount: '5' }] },
      steps: [
        { sender: 'alice', label: 'Create', code: 1, msg: {} },
        { sender: 'alice', label: 'Create recipient', code: 2, msg: {} },
        ...['contract1', 'contract0'].map((addr) => ({
          label: 'Send',
          sender: 'alice',
          address: 'contract0',
          msg: { send: { addr } },
          funds: [{ denom: 'uink', amount: '1' }],
        })),
      ],
    },
    sources: [
      `contract Forward {
        enum Msg { #Receive {} }
        #instantiate() {}
        exec #send(addr: Addr) {
          @reply.error(failed)
          exec! Wasm.#execute(addr, serialize!(Msg.#Receive()), [Coin(1, "uink")]);
        }
        reply.error failed() {}
      }`,
      'contract Accept { #instantiate(){} exec #receive(){} }',
    ],
  };
  const [, , ok, caught] = recorder(bundle).run().frames;
  expect(transfers(ok).map((t) => t.to)).toEqual(['contract0', 'contract1']);
  expect(caught.tx.ok).toBe(true);
  expect(transfers(caught).map((t) => t.to)).toEqual(['contract0']);
});
