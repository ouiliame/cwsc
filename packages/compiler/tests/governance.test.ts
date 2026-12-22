import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Chain, inspect, type Coin } from '../../engine';
import { compile } from '../src/browser';

const source = readFileSync('tests/fixtures/Governance.cws', 'utf8');
const coin = (n: number) => ({ amount: String(n), denom: 'utest' });
const encode = (msg: unknown) =>
  Buffer.from(JSON.stringify(msg)).toString('base64');
const failed = { failed: true };

async function compare(
  source: string,
  module: string,
  runCases: (api: {
    addr: string;
    q: (key: string, want: unknown, fields?: object) => void;
    exec: (
      key: string,
      fields?: object,
      want?: unknown,
      coins?: Coin[]
    ) => void;
    check: (kind: string, msg: unknown, want?: unknown, funds?: Coin[]) => void;
  }) => void
) {
  const chain = new Chain();
  chain.account('owner', [coin(101)]);
  const id = chain.storeCode(source);
  const init = chain.instantiate('owner', id, {}, { admin: 'owner' });
  expect(init.ok, init.error).toBeTrue();
  const addr = init.address;
  if (module === 'deposits') {
    const tokenSource = [
      'allowance/src/lib',
      'cw20-base/src/lib',
      'cw20-base/example',
    ]
      .map((name) => library(name).replace(/^import .*$/gm, ''))
      .join('\n');
    const token = chain.instantiate('owner', chain.storeCode(tokenSource), {
      name: 'Tickets',
      symbol: 'TKT',
      decimals: 6,
    });
    expect(token.address).toBe('contract1');
  }
  const input: string[] = [];
  const expected: unknown[] = [];
  function check(
    kind: string,
    msg: any,
    want: unknown = null,
    funds: Coin[] = []
  ) {
    function apply() {
      const read = (data: unknown) => ({ ok: true, data, error: '' });
      if (kind.startsWith('as/'))
        return chain.execute(kind.slice(3), addr, msg, funds);
      switch (kind) {
        case 'token':
          return chain.execute('owner', 'contract1', msg);
        case 'migrate':
          return chain.migrate('owner', addr, id, msg);
        case 'query':
          return chain.query(addr, msg);
        case 'execute':
          return chain.execute('owner', addr, msg, funds);
        case 'advance':
          chain.advanceBlock();
          return read(null);
        case 'raw':
          return read(JSON.stringify(chain.state(addr)[msg]) ?? null);
        case 'admin':
          return read(chain.contracts.find((c) => c.address === msg)?.admin);
        default:
          throw Error('Unknown operation ' + kind);
      }
    }
    const result = apply();
    const actual = result.ok ? result.data : failed;
    expect(actual, JSON.stringify(msg) + ' ' + result.error).toEqual(want);
    input.push(JSON.stringify([kind, msg, funds]));
    expected.push(actual);
  }
  const q = (key: string, want: unknown, fields = {}) =>
    check('query', { [key]: fields }, want);
  const exec = (
    key: string,
    fields = {},
    want: unknown = null,
    coins: Coin[] = []
  ) => check('execute', { [key]: fields }, want, coins);
  runCases({ q, exec, check, addr });
  const { files, diagnostics } = compile(source);
  expect(diagnostics).toEqual([]);
  mkdirSync('.cache', { recursive: true });
  const cwd = mkdtempSync(resolve('.cache/governance-'));
  try {
    files['Cargo.toml'] =
      files['Cargo.toml'].replace(
        'cw-multi-test = "0.20.1"',
        'cw-multi-test = { version="0.20.1", features=["cosmwasm_1_2"] }'
      ) + '\n[dev-dependencies.serde_json]\nversion="1"\n';
    if (module === 'deposits') {
      const token = compile(library('cw20-base/example'));
      expect(token.diagnostics).toEqual([]);
      files['Cargo.toml'] += '\n[dev-dependencies.tickets]\npath="tickets"\n';
      for (const [path, text] of Object.entries(token.files))
        await Bun.write(join(cwd, 'tickets', path), text);
    }
    for (const [path, text] of Object.entries(files))
      await Bun.write(join(cwd, path), text);
    let driver = readFileSync('tests/fixtures/governance.rs', 'utf8').replace(
      'governance::governance::',
      module + '::' + module + '::'
    );
    if (module === 'deposits')
      driver =
        driver.replace('// token setup', 'setup_token(&mut app,&owner);') +
        '\n' +
        readFileSync('tests/fixtures/token-setup.rs', 'utf8');
    if (!files['src/lib.rs'].includes('pub fn reply('))
      driver = driver.replace('.with_reply(reply)', '');
    if (!files['src/lib.rs'].includes('pub fn migrate('))
      driver = driver.replace('.with_migrate(migrate)', '');
    await Bun.write(join(cwd, 'examples/check.rs'), driver);
    const run = Bun.spawnSync(
      ['cargo', 'run', '--quiet', '--example', 'check'],
      {
        cwd,
        env: {
          ...process.env,
          CARGO_TARGET_DIR: resolve(
            process.env.CARGO_TARGET_DIR ?? '../../.cache/target'
          ),
        },
        stdin: Buffer.from(input.join('\n') + '\n'),
      }
    );
    expect(run.exitCode, run.stderr.toString()).toBe(0);
    const lines = run.stdout.toString().trim().split('\n');
    expect(lines).toHaveLength(expected.length);
    lines.forEach((line, i) =>
      expect(JSON.parse(line), input[i]).toEqual(expected[i])
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test(
  'governance messages agree with generated 1.5 entry points',
  () =>
    compare(source, 'governance', ({ addr, q, exec, check }) => {
      q('info', { contract: 'governance', version: '1' });
      q('expired', false);
      q('active', { active: true }, { addr: 'missing' });
      q('required', failed, { addr: 'missing' });
      q('active', { active: false }, { addr });
      exec('vote');
      q('weight', 3);
      exec('add', { addr: 'alice' });
      q('hooks', ['alice']);
      exec('insert', { addr: 'bob', index: 0 });
      exec('insert', { addr: 'bob', index: 4294967296 }, failed);
      q('hooks', ['bob', 'alice']);
      q('rate', { percent: '0.6' }, { n: 60 });
      q('percent', '0.6', { rule: { percent: '0.6' } });
      q('percent', '0', { rule: { majority: {} } });
      q('later', '2000000017', { t: '17' });
      exec('start', { duration: { height: 1 } });
      q('deadline', { at_height: 2 });
      q('expired', false);
      check('advance', {});
      q('expired', true);
      exec('start', { duration: { time: 5 } });
      q('deadline', { at_time: '1700000010000000000' });
      q('expired', false);
      check('advance', {});
      q('expired', true);
      const max = (1n << 128n) - 1n;
      q('decode', 'aabbcc', { s: 'AabBcC' });
      q('decode', failed, { s: 'abc' });
      q(
        'hash',
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
        { data: 'YWJj' }
      );
      q('price', '-0.125', { value: '-0.25', factor: '0.5' });
      q('price', '0.000000000000000001', {
        value: '-0.000000000000000001',
        factor: '-1.2',
      });
      q('price', failed, { value: '01.0000000000000000001', factor: '1' });
      q('price', failed, { value: '5' + '0'.repeat(58), factor: '2' });
      q('wire_id', 128, { data: 'CIAB' });
      q('wire_id', failed, { data: 'CIA=' });
      q('wire_id', failed, { data: 'CgFh' });
      q('wire_id', failed, { data: 'EAE=' });
      q('shorter', true, { a: { height: 2 }, b: { height: 5 } });
      q('shorter', failed, { a: { height: 2 }, b: { time: 5 } });
      q(
        'extend',
        { at_height: 12 },
        { expiry: { at_height: 10 }, duration: { height: 2 } }
      );
      q(
        'extend',
        { at_time: '2000000012' },
        { expiry: { at_time: '12' }, duration: { time: 2 } }
      );
      q('extend', failed, {
        expiry: { at_time: '18446744073709551615' },
        duration: { time: 1 },
      });
      q('extend', failed, { expiry: { at_height: 1 }, duration: { time: 1 } });
      q('narrow', String(max), { n: String(max) });
      q('narrow', failed, { n: String(max + 1n) });
      q('millis', '0.004', { n: 4 });
      q('fraction', '0.333333333333333333', { n: '1', d: '3' });
      q('fraction', failed, { n: '1', d: '0' });
      q('twice', String(2n * max), { n: String(max) });
      exec('set', { n: '7' });
      exec('set', { n: String(max) }, failed);
      q('wide', '7');
      q('paid', '14');
      exec('guard', {}, failed, [coin(2)]);
      exec('pay', {}, failed);
      exec('pay', {}, null, [coin(20)]);
      q('paid', '20');
      q('supply', coin(101));
      const send = (n: number) => ({
        bank: { send: { to_address: 'alice', amount: [coin(n)] } },
      });
      const msgs = [send(1), send(30)];
      exec('propose', { msgs });
      q('proposal', { msgs });
      exec('run', {}, failed);
      q('weight', 3);
      q('combine', 7, [3, 4]);
      q('combine', failed, [3]);
      q('funds', [coin(20)]);
      exec('propose', { msgs: [send(2), send(3)] });
      exec('run');
      exec('dispatch', { b: encode(send(1)) });
      q('funds', [coin(14)]);
      exec(
        'forward',
        {
          message: {
            instantiate: {
              admin: null,
              code_id: 1,
              msg: encode({}),
              funds: [],
              label: 'x',
            },
          },
        },
        failed
      );
      exec('forward', {
        message: {
          execute: {
            contract_addr: addr,
            msg: encode({ guard: {} }),
            funds: [],
          },
        },
      });
      for (const [n, admin] of [null, 'alice'].entries()) {
        exec('create', { admin, funds: [coin(1)], payload: encode({}) });
        check('admin', 'contract' + (n + 1), admin);
      }
      q('funds', [coin(12)]);
      exec('attempt', { payload: encode({ vote: {} }), id: 1 });
      q('last_id', 1);
      exec('attempt', { payload: encode({ vote: {} }), id: 9 }, failed);
      exec('ask', { payload: encode({ answer: { data: 'aGk=' } }) });
      q('result', 'aGk=');
      exec('ask', { payload: encode({ answer: {} }) }, failed);
      q('result', 'aGk=');
      exec('record', { addr: 'alice', n: 5 });
      exec('record', { addr: 'alice', n: 7 });
      q('history', null, { addr: 'alice', h: 3 });
      q('total', null, { h: 3 });
      check('advance', {});
      exec('abort_record', { addr: 'alice' }, failed);
      q('history', 7, { addr: 'alice', h: 5 });
      q('total', 7, { h: 5 });
      exec('record', { addr: 'alice', n: 9 });
      exec('record', { addr: 'alice', n: 10 });
      q('history', 7, { addr: 'alice', h: 4 });
      q('total', 7, { h: 4 });
      check('advance', {});
      exec('erase', { addr: 'alice' });
      q('history', 10, { addr: 'alice', h: 5 });
      q('total', 10, { h: 5 });
      q('total', null, { h: 6 });
      for (const [id, addr, weight] of [
        [2, 'bob', 5],
        [2, 'alice', 7],
        [10, 'alice', 2],
        [1, 'zed', 8],
      ])
        exec('register', { id, addr, weight });
      q('page', [['alice', 7]], { id: 2, limit: 1 });
      q('page', [['bob', 5]], { id: 2, after: 'alice', limit: 2 });
      q('amounts', [8, 7, 2]);
      q('descending', [10, 2]);
      q('descending', [2, 1], { after: 10 });
      const salt = { payload: encode({}), salt: 'qg==' };
      exec('salted', salt);
      check('admin', 'contractaa', 'alice');
      exec('salted', salt, failed);
      exec('route', { payload: encode({ vote: {} }), proposal: 4000000000 });
      q('last_id', 4000000000);
      exec(
        'route',
        { payload: encode({ vote: {} }), proposal: 4294967296 },
        failed
      );
      check('raw', 'proposal_result', '4000000000');
      check('migrate', { compatible: {} });
      q('last_id', 4000000001);
      check('raw', 'proposal_result', '4000000001');
      check('raw', 'last_id', null);
      check('migrate', { compatible: {} }, failed);
      q('info', { contract: 'governance', version: '2' });
    }),
  180000
);

test('binding errors have source positions in both front ends', () => {
  for (const statement of [
    'exec! Wasm.#instantiate(code_id=1,msg=b,salt=b,label="x");',
    'exec! Wasm.#instantiate2(code_id=1,msg=b,label="x");',
    'exec! Chain.#send(b);',
    'let t = query! Chain.#query[U32](b);',
    'let t = Uint64();',
    'let t = sha256();',
    'let t = SignedDecimal256(b);',
    'let t = Proto.text(0,b);',
    'let t = Proto.uint64(19000,1);',
    'let t = Proto.join();',
    'let t = Proto.read_text(1,b);',
    'let t = Hex.decode("a");',
    'let t = b.extend();',
    'let t = b.shorter(b);',
    'let t = U128!();',
    'let t = Bank.valid_denom();',
    'let t = $state.power.at_height();',
    'let t = $state.power.prefix();',
    'let t = $state.power.keys(1,2,3,4);',
    'exec! Stargate.#send("x");',
    'exec! b;',
    'let n = $id;',
    'let n = CW2.get_contract_version!(1);',
    'let n = must_pay!($info);',
    'let n = Dec.percent();',
    'let n = U256();',
    'let n = Duration.#Time();',
    'let n = Expiration.#Never(2);',
    'let n = Timestamp.from_nanos();',
    'let n = n.checked_add();',
    'let n = query! Bank.#supply();',
    'let n = query! Wasm.#smart(b,b);',
    'let n = b.full_mul();',
    'let n = Wasm.#execute.parse_response!(b);',
    'b.push();',
    'b.insert(0,b);',
    'b.remove_at(0);',
    '[b].push(b);',
  ]) {
    const bad =
      'contract Bad { #instantiate() {} exec #go(b: Binary) {\n  ' +
      statement +
      '\n} }';
    const error = compile(bad).diagnostics.find((d) => d.severity === 'error');
    expect(error?.line, statement).toBe(2);
    expect(error?.column).toBeGreaterThan(1);
    expect(() => inspect(bad), statement).toThrow();
  }
});

const library = (name: string) =>
  readFileSync('../../contracts/lib/' + name + '.cws', 'utf8');
test(
  'single choice, quorum and early voting decisions',
  () =>
    compare(library('voting'), 'voting', ({ q }) => {
      const majority = { majority: {} };
      const percent = (p: string) => ({ percent: p });
      const absolute = (percentage: object) => ({
        absolute_percentage: { percentage },
      });
      const quorum = {
        threshold_quorum: { threshold: majority, quorum: percent('0.5') },
      };
      const pass = { passed: true, rejected: false };
      const reject = { passed: false, rejected: true };
      const open = { passed: false, rejected: false };
      function vote(
        rule: object,
        yes: number | bigint,
        no: number,
        abstain: number,
        want: unknown,
        expired = false,
        revoting = false,
        power: number | bigint = 10
      ) {
        q('decision', want, {
          rule,
          votes: { yes: String(yes), no: String(no), abstain: String(abstain) },
          power: String(power),
          expired,
          revoting,
        });
      }
      vote(absolute(majority), 5, 5, 0, reject);
      vote(absolute(percent('0.5')), 5, 5, 0, pass);
      vote(absolute(majority), 0, 0, 10, reject);
      vote(absolute(percent('1')), 8, 1, 0, reject);
      vote(absolute(percent('1')), 8, 0, 2, pass);
      vote(absolute(percent('0')), 1, 0, 0, failed);
      vote(absolute(percent('1.1')), 1, 0, 0, failed);
      vote(quorum, 4, 1, 0, open);
      vote(quorum, 4, 1, 0, pass, true);
      vote(quorum, 4, 0, 0, reject, true);
      vote(quorum, 6, 0, 0, open, false, true);
      vote(quorum, 6, 0, 0, pass, true, true);
      vote(quorum, 6, 5, 0, failed);
      vote({ absolute_count: { threshold: '3' } }, 3, 0, 0, pass);
      vote({ absolute_count: { threshold: '3' } }, 1, 8, 0, reject);
      const max = (1n << 128n) - 1n;
      vote(absolute(majority), max, 0, 0, pass, false, false, max);
      vote(absolute(percent('1')), max, 0, 0, pass, false, false, max);
    }),
  180000
);

test('invalid routes and aliases point at the offending declaration', () => {
  for (const decl of [
    'reply.error bad(a: String) {}',
    'sudo(value: U64) {}',
    'sudo([value: U64]) { let sender = $info.sender; }',
    'state { @key("x") one: U64 @key("x") two: U64 }',
    'state { @legacy("old") old: U64 } migrate() { $state.old = 2; }',
    'state { @legacy("old") old[Addr]: U64 } migrate() { $state.old[Addr.unchecked("alice")].remove(); }',
    'state { @legacy("old") old: U64 } query #leak() -> U64 { let { old } = $state; return old; }',
    'state { @legacy("old") old: U64 } query #old() -> U64 { return $state.old; }',
    'exec #bad([]) {}',
    'migrate([one: U64, two: U64]) {}',
  ]) {
    const bad = 'contract Bad { #instantiate() {}\n  ' + decl + '\n}';
    expect(
      compile(bad).diagnostics.find((d) => d.severity === 'error')?.line,
      decl
    ).toBe(2);
    expect(() => inspect(bad), decl).toThrow();
  }
});

test(
  'cw-ownable action envelopes and transfer lifetime',
  () =>
    compare(library('ownable'), 'ownable', ({ check, q }) => {
      const action = (
        actor: string,
        update_ownership: unknown,
        want: unknown = null
      ) => check('as/' + actor, { update_ownership }, want);
      const offer = (new_owner: string, expiry: object | null = null) => ({
        transfer_ownership: { new_owner, expiry },
      });
      const state = (
        owner: string | null,
        pending_owner: string | null = null,
        pending_expiry: object | null = null
      ) => q('ownership', { owner, pending_owner, pending_expiry });
      const expiry = { at_height: 2 };
      state('owner');
      action('alice', offer('bob'), failed);
      action('owner', offer('X'), failed);
      action('owner', offer('alice', expiry));
      state('owner', 'alice', expiry);
      action('bob', 'accept_ownership', failed);
      check('advance', {});
      action('alice', 'accept_ownership', failed);
      action('owner', offer('bob'));
      action('bob', 'accept_ownership');
      state('bob');
      action('owner', 'renounce_ownership', failed);
      action('bob', 'renounce_ownership');
      state(null);
      action('bob', offer('alice'), failed);
    }),
  180000
);

test(
  'hook order, authorization, duplicate and absent hooks',
  () =>
    compare(library('hooks'), 'hooks', ({ exec, q, check }) => {
      check('as/bob', { add_hook: { addr: 'alice' } }, failed);
      exec('add_hook', { addr: 'a' }, failed);
      for (const addr of ['alice', 'bob', 'carol']) exec('add_hook', { addr });
      exec('add_hook', { addr: 'bob' }, failed);
      q('hooks', ['alice', 'bob', 'carol']);
      exec('notify', { payload: encode({}) }, failed);
      exec('remove_hook', { addr: 'bob' });
      exec('remove_hook', { addr: 'bob' }, failed);
      exec('remove_index', { index: 2 }, failed);
      q('hooks', ['alice', 'carol']);
      exec('remove_index', { index: 0 });
      q('hooks', ['carol']);
    }),
  180000
);

test(
  'claims keep immature entries and cap the queue',
  () =>
    compare(library('claims'), 'claims', ({ exec, q, check }) => {
      const lock = (height: number, want: unknown = null) =>
        exec('lock', { duration: { height } }, want, [coin(1)]);
      const pending = (claims: unknown[]) =>
        q('claims', claims, { address: 'owner' });
      pending([]);
      lock(2);
      lock(1);
      exec('claim', {}, failed);
      check('advance', {});
      exec('claim');
      pending([{ amount: '1', release_at: { at_height: 3 } }]);
      check('advance', {});
      exec('claim');
      pending([]);
      for (let n = 0; n < 100; n++) lock(1);
      lock(1, failed);
      check('advance', {});
      exec('claim');
      pending([]);
    }),
  180000
);

test(
  'native denomination syntax and exact deposits',
  () =>
    compare(library('deposits'), 'deposits', ({ q, exec, check }) => {
      for (const native of [
        'ab',
        'a'.repeat(129),
        '9token',
        'a🌱b',
        'u test',
        'u!x',
      ])
        exec('configure', { denom: { native } }, failed);
      exec('configure', { denom: { native: 'utest' } });
      exec('collect', { amount: '2' }, failed, [coin(3)]);
      exec('collect', { amount: '2' }, null, [coin(2)]);
      q('balance', '2');
      check('as/alice', { withdraw: {} }, failed);
      exec('withdraw');
      q('balance', '0');
    }),
  180000
);

test(
  'CW20 token info, allowance and transfers',
  () =>
    compare(library('deposits'), 'deposits', ({ q, exec, check, addr }) => {
      exec('configure', { denom: { cw20: 'missing' } }, failed);
      exec('configure', { denom: { cw20: 'contract1' } });
      check('token', { mint: { recipient: 'owner', amount: '12' } });
      exec('collect', { amount: '4' }, failed);
      q('balance', '0');
      check('token', { increase_allowance: { spender: addr, amount: '4' } });
      exec('collect', { amount: '4' });
      q('balance', '4');
      exec('collect', { amount: '1' }, failed);
      exec('withdraw');
      q('balance', '0');
    }),
  180000
);

test(
  'a secondary owner lookup is atomic on replace and remove',
  () =>
    compare(library('indexed'), 'indexed', ({ exec, q }) => {
      const ids = (holder: string, want: number[]) =>
        q('ids', want, { holder, limit: 10 });
      exec('replace', { id: 3, holder: 'alice' });
      exec('replace', { id: 1, holder: 'alice' });
      exec('replace', { id: 3, holder: 'X' }, failed);
      ids('alice', [1, 3]);
      exec('replace', { id: 3, holder: 'bob' });
      ids('alice', [1]);
      ids('bob', [3]);
      exec('erase', { id: 3 });
      ids('bob', []);
    }),
  180000
);

test(
  'snapshot vectors preserve IDs across expiry, removal and re-delegation',
  () =>
    compare(library('delegations'), 'delegations', ({ exec, q, check }) => {
      const a = { id: 0, item: 'alice', expiration: null };
      const b = { id: 1, item: 'bob', expiration: 3 };
      const active = (height: number, want: object[]) =>
        q('active', want, { account: 'owner', height });
      exec('add', { account: 'alice' });
      exec('add', { account: 'bob', expiration: 3 });
      active(1, []);
      check('advance', {});
      active(2, [a, b]);
      exec('remove', { id: 0 });
      exec('remove', { id: 0 }, failed);
      exec('add', { account: 'alice' });
      active(2, [a, b]);
      check('advance', {});
      active(3, [{ ...a, id: 2 }]);
      active(2, [a, b]);
    }),
  180000
);

test(
  'changes propagate through scheduled decreases, including rollback',
  () =>
    compare(library('wormhole'), 'wormhole', ({ exec, q, check }) => {
      const change = (
        height: number,
        amount: number,
        decrease = false,
        want: unknown = null
      ) => exec('change', { height, amount: String(amount), decrease }, want);
      const balance = (height: number, want: string | null) =>
        q('balance', want, { account: 'owner', height });
      balance(1, null);
      change(2, 20);
      change(7, 12, true);
      change(4, 6);
      balance(1, null);
      balance(3, '20');
      balance(4, '26');
      balance(7, '14');
      change(3, 15, true, failed);
      balance(4, '26');
      balance(7, '14');
      check('advance', {});
      change(1, 3, false, failed);
    }),
  180000
);
