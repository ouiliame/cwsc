import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { gen, invariant, property, suite, test, type Scenario } from '../index';

const root = '../../../contracts/lib/';
const coin = (n: number) => [{ denom: 'upaper', amount: String(n) }];
function consumer(name: string, cases: Scenario[]) {
  // Use the working tree, including each consumer's transitive base contract.
  const imports = Object.fromEntries(
    [name, 'ownership', 'allowance', 'math'].map((pkg) => [
      pkg,
      root + pkg + '/src/lib.cws',
    ])
  );
  return suite(root + name + '/example.cws', cases, imports);
}

// Each rejected payment must restore the sender's balance as well as storage.
function nonpayable(
  init: Record<string, unknown>,
  messages: Record<string, unknown>[]
) {
  return test('unexpected payments leave storage and balances unchanged', (t) => {
    t.account('alice', coin(1));
    t.rejectInit('alice', init, 'Unexpected funds', coin(1));
    strictEqual(t.balance('alice', 'upaper'), '1');
    t.instantiate('alice', init);
    const before = t.snapshot();
    for (const message of messages) {
      t.reject('alice', message, 'Unexpected funds', coin(1));
      deepStrictEqual(t.snapshot(), before);
    }
  });
}

export default [
  consumer('ownership', [
    nonpayable({}, [
      { propose: { account: 'bob' } },
      { cancel: {} },
      { accept: {} },
      { reset: { value: 1 } },
    ]),
    test('a cancelled offer cannot be accepted', (t) => {
      t.instantiate();
      const offer = { propose: { account: 'bob' } };
      t.reject('bob', offer, 'OwnerOnly');
      t.execute('alice', offer);
      t.reject('bob', { cancel: {} }, 'OwnerOnly');
      t.execute('alice', { cancel: {} });
      t.reject('bob', { accept: {} }, 'NoOffer');
      strictEqual(t.query({ owner: {} }), 'alice');
    }),
    test('a second offer supersedes the first', (t) => {
      t.instantiate();
      t.execute('alice', { propose: { account: 'bob' } });
      t.execute('alice', { propose: { account: 'carol' } });
      t.reject('bob', { accept: {} }, 'NomineeOnly');
      t.execute('carol', { accept: {} });
      t.reject('alice', { reset: { value: 2 } }, 'OwnerOnly');
      t.execute('carol', { reset: { value: 3 } });
      strictEqual(t.query({ reading: {} }), 3);
      strictEqual(t.query({ owner: {} }), 'carol');
      strictEqual(t.query({ pending: {} }), false);
    }),
  ]),

  consumer('access-roles', [
    nonpayable({}, [
      { grant: { account: 'bob', role: 'editor' } },
      { revoke: { account: 'bob', role: 'editor' } },
      { write: { text: 'Title' } },
    ]),
    test('revocation keeps the last authorized headline', (t) => {
      t.instantiate();
      const permission = { account: 'bob', role: 'editor' };
      t.reject('bob', { grant: permission }, 'OwnerOnly');
      t.reject('bob', { revoke: permission }, 'OwnerOnly');
      t.reject('alice', { grant: { ...permission, role: '' } }, 'Empty role');
      t.execute('alice', { grant: permission });
      t.execute('bob', { write: { text: 'First edition' } });
      t.execute('alice', { revoke: permission });
      t.reject('bob', { write: { text: 'Second edition' } }, 'MissingRole');
      strictEqual(t.query({ has_role: permission }), false);
      strictEqual(t.query({ headline: {} }), 'First edition');
    }),
  ]),

  consumer('pausable', [
    nonpayable({}, [{ pause: {} }, { resume: {} }, { print: {} }]),
    test('the new owner can resume a paused press', (t) => {
      t.instantiate();
      t.reject('eve', { pause: {} }, 'OwnerOnly');
      t.reject('alice', { resume: {} }, 'AlreadyActive');
      t.execute('alice', { pause: {} });
      t.reject('alice', { pause: {} }, 'Paused');
      strictEqual(t.query({ paused: {} }), true);
      t.reject('eve', { print: {} }, 'Paused');
      t.execute('alice', { propose: { account: 'bob' } });
      t.execute('bob', { accept: {} });
      t.reject('alice', { resume: {} }, 'OwnerOnly');
      t.execute('bob', { resume: {} });
      t.execute('eve', { print: {} });
      strictEqual(t.query({ copies: {} }), '1');
    }),
  ]),

  consumer('allowance', [
    nonpayable({}, [
      { increase_allowance: { spender: 'bob', amount: '1' } },
      { decrease_allowance: { spender: 'bob', amount: '1' } },
      { print: { owner: 'alice', pages: '1' } },
    ]),
    invariant(
      'spending and reductions never overdraw a budget',
      gen.record({
        action: gen.pick(['increase', 'decrease', 'print']),
        amount: gen.int(0, 20),
      }),
      {
        setup(t) {
          t.instantiate();
          return { left: 0 };
        },
        step(t, model, { action, amount }) {
          if (action === 'print') {
            const msg = { print: { owner: 'alice', pages: String(amount) } };
            if (!amount) t.reject('bob', msg, 'ZeroAmount');
            else if (amount > model.left)
              t.reject('bob', msg, 'InsufficientAllowance');
            else {
              t.execute('bob', msg);
              model.left -= amount;
            }
          } else {
            t.execute('alice', {
              [action + '_allowance']: {
                spender: 'bob',
                amount: String(amount),
              },
            });
            model.left =
              action === 'increase'
                ? model.left + amount
                : Math.max(0, model.left - amount);
          }
        },
        check(t, model) {
          strictEqual(
            t.query({ allowance: { owner: 'alice', spender: 'bob' } }),
            String(model.left)
          );
          strictEqual(
            t.query({ allowance: { owner: 'alice', spender: 'eve' } }),
            '0'
          );
        },
      }
    ),
  ]),

  consumer('cw20-base', [
    nonpayable({ name: 'Tickets', symbol: 'TIX', decimals: 0 }, [
      { mint: { recipient: 'bob', amount: '1' } },
      { burn: { amount: '1' } },
      { transfer: { recipient: 'bob', amount: '1' } },
      { transfer_from: { owner: 'alice', recipient: 'bob', amount: '1' } },
      { send: { contract: 'venue', amount: '1', msg: '' } },
    ]),
    test('mint and burn change supply by exactly the settled amount', (t) => {
      const info = { name: 'Tickets', symbol: 'TIX', decimals: 0 };
      t.rejectInit('alice', { ...info, decimals: 19 }, 'Too many decimals');
      t.instantiate('alice', info);
      const mint = { recipient: 'bob', amount: '9' };
      t.reject('bob', { mint }, 'MinterOnly');
      t.reject('alice', { mint: { ...mint, amount: '0' } }, 'ZeroAmount');
      t.execute('alice', { mint });
      t.execute('bob', { burn: { amount: '4' } });
      t.reject(
        'bob',
        { send: { contract: 'venue', amount: '6', msg: '' } },
        'InsufficientBalance'
      );
      deepStrictEqual(t.query({ token_info: {} }), {
        ...info,
        total_supply: '5',
      });
      deepStrictEqual(t.query({ balance: { address: 'bob' } }), {
        balance: '5',
      });
    }),
    test('a failed debit restores the allowance and balances', (t) => {
      t.instantiate('alice', { name: 'Tickets', symbol: 'TIX', decimals: 0 });
      t.execute('alice', { mint: { recipient: 'alice', amount: '2' } });
      t.execute('alice', {
        increase_allowance: { spender: 'bob', amount: '3' },
      });
      const transfer_from = { owner: 'alice', recipient: 'carol', amount: '3' };
      const before = t.snapshot();
      t.reject('bob', { transfer_from }, 'InsufficientBalance');
      deepStrictEqual(t.snapshot(), before);
      t.execute('bob', { transfer_from: { ...transfer_from, amount: '2' } });
      strictEqual(
        t.query({ allowance: { owner: 'alice', spender: 'bob' } }),
        '1'
      );
      deepStrictEqual(t.query({ balance: { address: 'carol' } }), {
        balance: '2',
      });
    }),
    invariant(
      'transfers conserve the issued supply',
      gen.record({
        sender: gen.pick(['alice', 'bob']),
        recipient: gen.pick(['alice', 'bob']),
        n: gen.int(0, 12),
      }),
      {
        setup(t) {
          t.instantiate('alice', {
            name: 'Tickets',
            symbol: 'TIX',
            decimals: 0,
          });
          t.execute('alice', { mint: { recipient: 'alice', amount: '10' } });
          return { alice: 10, bob: 0 };
        },
        step(t, model, { sender, recipient, n }) {
          const msg = { transfer: { recipient, amount: String(n) } };
          if (!n) t.reject(sender, msg, 'ZeroAmount');
          else if (n > model[sender])
            t.reject(sender, msg, 'InsufficientBalance');
          else {
            t.execute(sender, msg);
            model[sender] -= n;
            model[recipient] += n;
          }
        },
        check(t, model) {
          for (const [address, n] of Object.entries(model))
            deepStrictEqual(t.query({ balance: { address } }), {
              balance: String(n),
            });
          strictEqual(t.query({ issued: {} }), String(model.alice + model.bob));
        },
      }
    ),
  ]),

  consumer('cw721-base', [
    nonpayable({ name: 'Prints', symbol: 'INK' }, [
      { mint: { token_id: '1', token_uri: 'plate', owner: 'bob' } },
      { transfer_nft: { token_id: '1', recipient: 'bob' } },
      { burn: { token_id: '1' } },
    ]),
    test('a transfer preserves the URI and moves burn authority', (t) => {
      t.instantiate('alice', { name: 'Prints', symbol: 'INK' });
      const token_id = 'plate-7',
        token_uri = 'ipfs://plate-7';
      const mint = { token_id, token_uri, owner: 'alice' };
      deepStrictEqual(t.query({ contract_info: {} }), {
        name: 'Prints',
        symbol: 'INK',
      });
      t.reject('bob', { mint }, 'MinterOnly');
      t.reject(
        'alice',
        { transfer_nft: { token_id, recipient: 'bob' } },
        'UnknownToken'
      );
      t.execute('alice', { mint });
      t.reject('alice', { mint }, 'AlreadyMinted');
      t.reject(
        'bob',
        { transfer_nft: { token_id, recipient: 'bob' } },
        'OwnerOnly'
      );
      t.execute('alice', { transfer_nft: { token_id, recipient: 'bob' } });
      t.reject('alice', { burn: { token_id } }, 'OwnerOnly');
      strictEqual(t.query({ uri: { token_id } }), token_uri);
      deepStrictEqual(t.query({ owner_of: { token_id } }), {
        token_uri,
        owner: 'bob',
      });
      t.execute('bob', { burn: { token_id } });
      t.reject('bob', { burn: { token_id } }, 'UnknownToken');
      strictEqual(t.query({ num_tokens: {} }), 0);
    }),
  ]),

  consumer('escrow', [
    test('the arbiter can settle a funded order only once', (t) => {
      const order = { recipient: 'printer', arbiter: 'judge', deadline: 2 };
      t.account('alice', coin(8));
      t.rejectInit('alice', order, 'Expected one coin');
      t.rejectInit('alice', { ...order, deadline: 1 }, 'Expired', coin(7));
      t.instantiate('alice', order, coin(7));
      strictEqual(t.query({ deadline: {} }), 2);
      t.reject('alice', { refund: {} }, 'Unexpected funds', coin(1));
      t.reject('alice', { release: {} }, 'Unexpected funds', coin(1));
      t.reject('judge', { refund: {} }, 'Unauthorized');
      t.reject('alice', { release: {} }, 'Unauthorized');
      t.execute('judge', { release: {} });
      t.reject('judge', { release: {} }, 'Closed');
      strictEqual(t.balance('printer', 'upaper'), '7');
      strictEqual(t.query({ closed: {} }), true);
    }),
    test('refund and release meet at the deadline', (t) => {
      t.account('alice', coin(9));
      t.instantiate(
        'alice',
        { recipient: 'printer', arbiter: 'judge', deadline: 2 },
        coin(7)
      );
      t.reject('alice', { refund: {} }, 'TooEarly');
      t.advance();
      t.reject('judge', { release: {} }, 'Expired');
      t.execute('alice', { refund: {} });
      strictEqual(t.balance('alice', 'upaper'), '9');
      t.reject('alice', { refund: {} }, 'Closed');
    }),
  ]),

  consumer('vesting', [
    test('the beneficiary can claim once at the cliff', (t) => {
      t.account('alice', coin(13));
      t.rejectInit(
        'alice',
        { beneficiary: 'bob', cliff: 2 },
        'Expected one coin'
      );
      t.rejectInit(
        'alice',
        { beneficiary: 'bob', cliff: 1 },
        'Expected a future cliff',
        coin(12)
      );
      t.instantiate('alice', { beneficiary: 'bob', cliff: 2 }, coin(12));
      t.reject('alice', { claim: {} }, 'Unexpected funds', coin(1));
      t.reject('alice', { claim: {} }, 'BeneficiaryOnly');
      strictEqual(t.query({ cliff: {} }), 2);
      strictEqual(t.query({ claimable: {} }), '0');
      t.reject('bob', { claim: {} }, 'TooEarly');
      t.advance();
      strictEqual(t.query({ claimable: {} }), '12');
      t.execute('bob', { claim: {} });
      strictEqual(t.balance('bob', 'upaper'), '12');
      t.reject('bob', { claim: {} }, 'AlreadyClaimed');
    }),
  ]),

  consumer('splitter', [
    test('the split requires two positive shares and one payment', (t) => {
      const config = { first: 'artist', second: 'printer', bps: '1' };
      t.account('alice', coin(1));
      t.rejectInit('alice', config, 'Unexpected funds', coin(1));
      for (const bps of ['0', '10000'])
        t.rejectInit(
          'alice',
          { ...config, bps },
          'Expected 1 to 9999 basis points'
        );
      t.instantiate('alice', config);
      strictEqual(t.query({ basis_points: {} }), '1');
      t.reject('alice', { split: {} }, 'Expected one coin');
    }),
    property(
      'the second recipient gets the rounding remainder',
      gen.record({
        amount: gen.int(1, 10000),
        bps: gen.int(1, 9999),
      }),
      (t, { amount, bps }) => {
        t.account('alice', coin(amount));
        t.instantiate('alice', {
          first: 'artist',
          second: 'printer',
          bps: String(bps),
        });
        const left = Math.floor((amount * bps) / 10000);
        strictEqual(
          t.query({ preview: { amount: String(amount) } }),
          String(left)
        );
        t.execute('alice', { split: {} }, coin(amount));
        strictEqual(t.balance('artist', 'upaper'), String(left));
        strictEqual(t.balance('printer', 'upaper'), String(amount - left));
        strictEqual(t.balance(t.address, 'upaper'), '0');
      }
    ),
  ]),

  consumer('math', [
    nonpayable({}, []),
    test('the intermediate product may exceed 128 bits', (t) => {
      t.instantiate();
      const value = String((1n << 128n) - 1n);
      strictEqual(t.query({ floor: { value, n: value, d: value } }), value);
      t.rejectQuery({ ceil: { value, n: '1', d: '0' } }, 'ZeroDenominator');
    }),
    property('reams round up at each 500 sheet boundary', gen.int(), (t, n) => {
      t.instantiate();
      strictEqual(
        t.query({ reams: { sheets: String(n) } }),
        String(Math.ceil(n / 500))
      );
    }),
  ]),
];
