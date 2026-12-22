import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { fuzz, gen, invariant, property, suite, test } from '../index';

const root = '../../../contracts/lib/';
const funds = (n: number) => [{ denom: 'utest', amount: String(n) }];

export default [
  suite(root + 'claims.cws', [
    test('height and time locks mature independently', (t) => {
      t.account('alice', funds(9));
      t.instantiate();
      t.execute('alice', { lock: { duration: { height: 1 } } }, funds(4));
      t.execute('alice', { lock: { duration: { time: 10 } } }, funds(5));
      t.reject('alice', { claim: {} }, 'No mature claims');
      t.advance(9);
      t.execute('alice', { claim: {} });
      strictEqual(t.balance('alice', 'utest'), '4');
      deepStrictEqual(t.query({ claims: { address: 'alice' } }), [
        { amount: '5', release_at: { at_time: '1700000010000000000' } },
      ]);
      t.advance(1);
      t.execute('alice', { claim: {} });
      strictEqual(t.balance('alice', 'utest'), '9');
      deepStrictEqual(t.query({ claims: { address: 'alice' } }), []);
    }),
  ]),

  suite(root + 'delegations.cws', [
    test('a historical read sees the start of the block and respects expiry', (t) => {
      t.instantiate();
      t.execute('alice', { add: { account: 'bob', expiration: 3 } });
      t.execute('alice', { add: { account: 'carol' } });
      const active = (height: number) =>
        t.query({ active: { account: 'alice', height } });
      deepStrictEqual(active(1), []);
      t.advance();
      const bob = { id: 0, item: 'bob', expiration: 3 };
      const carol = { id: 1, item: 'carol', expiration: null };
      deepStrictEqual(active(2), [bob, carol]);
      t.advance();
      deepStrictEqual(active(3), [carol]);
      t.reject('alice', { remove: { id: 0 } }, 'No active delegation');
      t.execute('alice', { remove: { id: 1 } });
      deepStrictEqual(active(2), [bob, carol]);
      deepStrictEqual(active(4), []);
    }),
  ]),

  suite(root + 'deposits.cws', [
    test('an incorrect payment rolls back before the next withdrawal', (t) => {
      t.account('alice', funds(10));
      t.instantiate();
      const configure = { denom: { native: 'utest' } };
      t.reject('eve', { configure }, 'Admin required');
      t.reject(
        'alice',
        { configure: { denom: { native: '!' } } },
        'Invalid native denomination'
      );
      t.execute('alice', { configure });
      t.reject('alice', { configure }, 'Already configured');
      t.reject('alice', { collect: { amount: '0' } }, 'Zero deposit');
      const before = t.snapshot();
      t.reject(
        'alice',
        { collect: { amount: '4' } },
        'Deposit amount mismatch',
        funds(3)
      );
      deepStrictEqual(t.snapshot(), before);
      t.execute('alice', { collect: { amount: '4' } }, funds(4));
      strictEqual(t.query({ balance: {} }), '4');
      t.execute('alice', { withdraw: {} });
      strictEqual(t.query({ balance: {} }), '0');
      strictEqual(t.balance('alice', 'utest'), '10');
    }),
  ]),

  suite(root + 'hooks.cws', [
    test('only the admin can edit or notify hooks', (t) => {
      t.instantiate();
      const notify = { payload: 'e30=' };
      for (const msg of [
        { add_hook: { addr: 'bob' } },
        { remove_hook: { addr: 'bob' } },
        { remove_index: { index: 0 } },
        { notify },
      ])
        t.reject('eve', msg, 'Admin required');
      t.execute('alice', { notify });
    }),
    fuzz(
      'the hook list preserves registration order across edits',
      (t, bytes) => {
        t.instantiate();
        const hooks: string[] = [];
        for (const byte of bytes) {
          const addr = 'hook' + (byte & 7);
          if (byte & 128) {
            if (hooks.includes(addr))
              t.reject('alice', { add_hook: { addr } }, 'Already registered');
            else {
              t.execute('alice', { add_hook: { addr } });
              hooks.push(addr);
            }
          } else if (byte & 64 && hooks.length) {
            const index = byte % hooks.length;
            t.execute('alice', { remove_index: { index } });
            hooks.splice(index, 1);
          } else if (!hooks.includes(addr))
            t.reject('alice', { remove_hook: { addr } }, 'Unknown hook');
          else {
            t.execute('alice', { remove_hook: { addr } });
            hooks.splice(hooks.indexOf(addr), 1);
          }
          deepStrictEqual(t.query({ hooks: {} }), hooks);
        }
      },
      {
        corpus: [
          [128, 129, 128, 64],
          [255, 7, 255, 7],
        ],
        maxBytes: 24,
      }
    ),
  ]),

  suite(root + 'indexed.cws', [
    test('a caller cannot assign or erase their own ID', (t) => {
      t.instantiate();
      t.reject('bob', { replace: { id: 0, holder: 'bob' } }, 'Admin required');
      t.reject('bob', { erase: { id: 0 } }, 'Admin required');
    }),
    invariant(
      'the reverse index agrees with the last owner of each ID',
      gen.record({
        id: gen.int(0, 6),
        holder: gen.pick(['alice', 'bob', 'carol']),
        erase: gen.pick([false, true]),
      }),
      {
        setup(t) {
          t.instantiate();
          return new Map<number, string>();
        },
        step(t, model, { id, holder, erase }) {
          if (erase && model.has(id)) {
            t.execute('alice', { erase: { id } });
            model.delete(id);
          } else {
            t.execute('alice', { replace: { id, holder } });
            model.set(id, holder);
          }
        },
        check(t, model) {
          for (const holder of ['alice', 'bob', 'carol']) {
            const ids = [...model]
              .filter(([, owner]) => owner === holder)
              .map(([id]) => id)
              .sort((a, b) => a - b);
            deepStrictEqual(t.query({ ids: { holder, limit: 10 } }), ids);
            deepStrictEqual(
              t.query({ ids: { holder, after: 0, limit: 2 } }),
              ids.filter((n) => n > 0).slice(0, 2)
            );
          }
        },
      }
    ),
  ]),

  suite(root + 'ownable.cws', [
    test('the transfer offer closes at its expiration height', (t) => {
      t.instantiate();
      const offer = (expiry: unknown) => ({
        update_ownership: { transfer_ownership: { new_owner: 'bob', expiry } },
      });
      const accept = { update_ownership: 'accept_ownership' };
      t.reject('bob', accept, 'No matching offer');
      t.execute('alice', offer({ at_height: 2 }));
      t.advance();
      t.reject('bob', accept, 'Offer expired');
      t.execute('alice', offer(null));
      t.execute('bob', accept);
      deepStrictEqual(t.query({ ownership: {} }), {
        owner: 'bob',
        pending_owner: null,
        pending_expiry: null,
      });
      t.execute('bob', { update_ownership: 'renounce_ownership' });
      t.reject('alice', offer(null), 'Owner required');
    }),
  ]),

  suite(root + 'voting.cws', [
    test('revoting defers a decision and quorum counts abstentions', (t) => {
      t.instantiate();
      const votes = { yes: '2', no: '1', abstain: '1' };
      const threshold = { percent: '0.6' };
      const rules = [
        { absolute_count: { threshold: '2' } },
        { absolute_percentage: { percentage: threshold } },
        { threshold_quorum: { threshold, quorum: { percent: '0.4' } } },
      ];
      const decision = { votes, power: '10', expired: false, revoting: true };
      for (const rule of rules)
        deepStrictEqual(t.query({ decision: { ...decision, rule } }), {
          passed: false,
          rejected: false,
        });
      const decide = (rule: object) => ({
        decision: { ...decision, rule, expired: true, revoting: false },
      });
      for (const rule of [rules[0], rules[2]])
        deepStrictEqual(t.query(decide(rule)), {
          passed: true,
          rejected: false,
        });
      deepStrictEqual(
        t.query(
          decide({
            threshold_quorum: { threshold, quorum: { percent: '0.5' } },
          })
        ),
        { passed: false, rejected: true }
      );
      t.rejectQuery(
        decide({ absolute_count: { threshold: '0' } }),
        'Threshold is zero'
      );
      const share = (percent: string) =>
        decide({ absolute_percentage: { percentage: { percent } } });
      t.rejectQuery(share('0'), 'Threshold is zero');
      t.rejectQuery(share('1.01'), 'Percentage exceeds one');
      const abstain = share('0.5');
      abstain.decision.votes = { yes: '0', no: '0', abstain: '10' };
      deepStrictEqual(t.query(abstain), { passed: false, rejected: true });
    }),
    property(
      'a tie falls short of a strict majority',
      gen.int(1, 1_000_000),
      (t, n) => {
        t.instantiate();
        const vote = (yes: number, no: number) =>
          t.query({
            decision: {
              rule: { absolute_percentage: { percentage: { majority: {} } } },
              votes: { yes: String(yes), no: String(no), abstain: '1' },
              power: String(yes + no + 1),
              expired: true,
              revoting: false,
            },
          });
        deepStrictEqual(vote(n, n), { passed: false, rejected: true });
        deepStrictEqual(vote(n + 1, n), { passed: true, rejected: false });
      }
    ),
  ]),

  suite(root + 'wormhole.cws', [
    test('an earlier edit propagates to each future balance', (t) => {
      t.instantiate();
      const change = (height: number, n: number) =>
        t.execute('alice', {
          change: {
            height,
            amount: String(Math.abs(n)),
            decrease: n < 0,
          },
        });
      const balance = (height: number) =>
        t.query({ balance: { account: 'alice', height } });
      change(10, 7);
      change(4, 8);
      change(5, -2);
      strictEqual(balance(3), null);
      strictEqual(balance(4), '8');
      strictEqual(balance(9), '6');
      strictEqual(balance(10), '13');
      t.advance();
      t.reject(
        'alice',
        { change: { height: 1, amount: '1', decrease: false } },
        'Cannot change the past'
      );
      strictEqual(balance(10), '13');
    }),
  ]),
];
