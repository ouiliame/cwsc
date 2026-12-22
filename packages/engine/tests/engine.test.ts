import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Chain, EngineError, inspect, type Result } from '../index';

function example(project: string, name: string) {
  return readFileSync(
    resolve(
      import.meta.dir,
      '../../../contracts/examples',
      project,
      'src',
      name + '.cws'
    ),
    'utf8'
  );
}
const counter = example('counter', 'Counter');
const coin = (amount: string, denom = 'uink') => ({ denom, amount });
function ok<T extends Result>(tx: T) {
  expect(tx.ok, JSON.stringify({ error: tx.error, span: tx.span })).toBe(true);
  return tx;
}
function deploy(c: Chain, source: string, msg: any = {}) {
  return ok(
    c.instantiate('alice', c.storeCode(source), msg, { admin: 'alice' })
  ).address;
}

test('handler metadata, inherited code, source spans and trace isolation', () => {
  const c = new Chain();
  const source = '// 🟧\n' + example('lang-features', 'Inheritance');
  expect(inspect(source).name).toBe('Inheritance');
  const addr = deploy(c, source);
  const tx = ok(c.execute('bob', addr, { advance: {} }));
  const write = tx.trace.find((s) => s.diff.length)!;
  expect(source.slice(write.span.start, write.span.end)).toContain(
    '$state.base_value += step()'
  );
  expect(
    source.split('\n')[write.span.line - 1].slice(write.span.column - 1)
  ).toStartWith('$state.base_value');
  expect(write.diff).toEqual([
    { address: addr, path: ['base_value'], before: 10, after: 12 },
  ]);
  expect(tx.trace.some((s) => s.handler === 'step' && s.depth === 1)).toBe(
    true
  );
  expect(tx.events[1].type).toBe('wasm-advanced');
  expect(c.state(addr)).toEqual({
    base_value: 12,
    extra: 0,
    calls: { bob: 1 },
  });
  tx.trace.length = 0;
  c.state(addr).calls.bob = 99;
  expect(c.transactions.at(-1)!.trace.length).toBeGreaterThan(2);
  expect(c.state(addr).calls.bob).toBe(1);
});

test('snapshots include failed transactions, future history, balances and code IDs', () => {
  const chain = new Chain({ chainId: 'paper', height: 5, time: 9 });
  chain.account('alice', [coin('20')]);
  const addr = deploy(chain, counter, { count: 2 });
  const saved = chain.snapshot();
  chain.advanceBlock();
  ok(chain.send('alice', 'bob', [coin('2')]));
  expect(chain.execute('bob', addr, { reset: {} }, [coin('1')]).error).toEqual(
    'Unauthorized'
  );
  const tx = ok(chain.execute('alice', addr, { decrement: {} }, [coin('4')]));
  expect(chain.balance(addr, 'uink')).toEqual('4');
  expect(chain.balance('bob', 'uink')).toEqual('2');
  expect(tx.block).toEqual({ chainId: 'paper', height: 6, time: 14 });
  const history = chain.history;
  chain.restore(saved);
  const copy = Chain.importJSON(chain.exportJSON());
  expect(copy.history).toEqual(chain.history);
  copy.restore(tx.position);
  expect(copy.history).toEqual(history);
  expect(copy.transactions.map((t) => t.id)).toEqual([1, 2, 3, 4]);
  expect(copy.events).toEqual(copy.transactions.flatMap((t) => t.events));
  expect(chain.balance('alice', 'uink')).toEqual('20');
  expect(chain.query(addr, { count: {} }).data).toEqual(2);
  expect(chain.snapshot()).toEqual(saved);
  ok(chain.execute('bob', addr, { increment: {} }));
  expect(() => chain.restore(tx.position)).toThrow();
  expect(chain.state(addr).count).toBe(3);
  chain.restore(0);
  expect(deploy(chain, counter)).toBe('contract0');
  expect(chain.codes).toHaveLength(1);
  expect(() => Chain.importJSON('{"version":2}')).toThrow(EngineError);
});

test('overflow at an intermediate operation rolls back funds, state and events', () => {
  const c = new Chain();
  c.account('alice', [coin('5')]);
  const addr = deploy(
    c,
    `contract Numbers {
    state { n: U8; large: U128; wide: U256; count: U64 }
    #instantiate(large: U128, wide: U256, count: U64) {
      $state.n = 0;
      $state.large = large;
      $state.wide = wide;
      $state.count = count;
    }
    exec #bad(n: U8) {
      $state.n = n;
      emit event(action="increment");
      $state.n = (n + 1) - 1;
    }
    exec #big() { $state.large += 1; }
    exec #small() { $state.n -= 1; }
    exec #divide(n: U8) { $state.n /= n; }
    query #wide() -> U256 { return $state.wide; }
  }`,
    {
      large: String(2n ** 128n - 1n),
      wide: String(2n ** 256n - 1n),
      count: String(2n ** 64n - 1n),
    }
  );
  const before = c.state(addr);
  const tx = c.execute('alice', addr, { bad: { n: 255 } }, [coin('1')]);
  expect(tx.error).toContain('overflow');
  expect(tx.trace.at(-1)?.diff[0]).toEqual({
    address: addr,
    path: ['n'],
    before: 255,
    after: 0,
  });
  expect(tx.events).toEqual([]);
  expect(c.balance('alice', 'uink')).toBe('5');
  expect(c.execute('alice', addr, { bad: { n: 256 } }).ok).toBe(false);
  expect(c.execute('alice', addr, { big: {} }).error).toContain('overflow');
  expect(c.execute('alice', addr, { small: {} }).error).toContain('overflow');
  expect(c.execute('alice', addr, { divide: { n: 0 } }).error).toContain(
    'zero'
  );
  expect(c.state(addr)).toEqual(before);
  expect(c.state(addr).count).toEqual(String(2n ** 64n - 1n));
  expect(ok(c.query(addr, { wide: {} })).data).toEqual(String(2n ** 256n - 1n));
});

test('migration changes code and keeps storage only on admin success', () => {
  const c = new Chain();
  const addr = deploy(c, counter, { count: 4 });
  const v2 = c.storeCode(`contract Upgrade {
    state { count: U32; old: U32 }
    error Blocked()
    migrate(by: U32) {
      $state.old = $state.count;
      if by == 0 { fail! Blocked(); }
      $state.count += by;
    }
    query #old() -> U32 { return $state.old; }
  }`);
  expect(c.migrate('bob', addr, v2, { by: 2 }).ok).toBe(false);
  expect(c.migrate('alice', addr, v2, { by: 0 }).error).toBe('Blocked');
  expect(c.source(addr)).toBe(counter);
  expect(c.state(addr)).toEqual({ owner: 'alice', count: 4 });
  ok(c.migrate('alice', addr, v2, { by: 2 }));
  expect(c.contracts[0].name).toBe('Upgrade');
  expect(c.query(addr, { old: {} }).data).toBe(4);
  expect(c.state(addr).count).toBe(6);
  expect(c.replay().contracts).toEqual(c.contracts);
});

const child = `contract Child {
  state { n: U32; sender: Addr }
  error Denied()
  #instantiate() { $state.n = 1; }
  exec #add(by: U32) {
    $state.n += by;
    $state.sender = $info.sender;
    if by == 3 { fail! Denied(); }
    emit event(by=by);
  }
  query #n() -> U32 { return $state.n; }
}`;
const parent = `contract Parent {
  state { tries: U32; seen: U32; reason: String; calls: U32 }
  enum Request { #Add(by: U32), #N {} }
  #instantiate() { $state.tries = 0; $state.calls = 0; }
  exec #fire(addr: Addr, by: U32) {
    $state.tries += 1;
    @reply.error(failed)
    exec! Wasm.#execute(addr, serialize!(Request.#Add(by)), [Coin(1, "uink")]);
    $state.seen = query! Wasm.#smart[U32](addr, Request.#N());
  }
  exec #uncaught(addr: Addr) {
    $state.tries += 1;
    exec! Child(addr).#add(2);
    exec! Child(addr).#add(3);
  }
  exec #observe(addr: Addr, by: U32) {
    exec! Child(addr).#add(by).reply_always(id=2);
  }
  exec #accept(addr: Addr) {
    exec! Child(addr).#add(1).reply_on_success(id=3);
  }
  exec #reject(addr: Addr) {
    @reply.success(rejected)
    exec! Child(addr).#add(1);
  }
  reply.error failed() { $state.reason = $error; }
  reply.success called() { $state.calls += 1; }
  reply.success accepted() { $state.reason = $events[0].type; }
  reply.success rejected() { fail! "rejected"; }
  query #read(addr: Addr) -> U32 { return query! Child(addr).#n(); }
}`;

test('deferred execution, reply modes, child rollback, parent rollback and smart queries', () => {
  const c = new Chain();
  c.account('alice', [coin('10')]);
  const addr = deploy(c, child);
  const sender = deploy(c, parent);
  ok(c.send('alice', sender, [coin('4')]));
  const caught = ok(c.execute('bob', sender, { fire: { addr, by: 3 } }));
  expect(caught.events.map((e) => e.type)).toEqual(['execute', 'reply']);
  expect(caught.trace.some((s) => s.kind === 'rollback')).toBe(true);
  expect(caught.messages[0]).toMatchObject({
    kind: 'execute',
    target: addr,
    id: 1,
    replyOn: 'error',
    funds: [coin('1')],
  });
  expect(c.state(addr)).toEqual({ n: 1 });
  expect(c.state(sender)).toMatchObject({
    tries: 1,
    reason: 'Denied',
    seen: 1,
  });
  expect(c.balance(sender, 'uink')).toBe('4');
  const success = ok(c.execute('bob', sender, { fire: { addr, by: 2 } }));
  expect(success.events.map((e) => e.type)).toEqual([
    'execute',
    'execute',
    'wasm',
  ]);
  expect(c.state(sender).seen).toBe(1);
  expect(c.state(addr)).toEqual({ n: 3, sender });
  expect(c.balance(addr, 'uink')).toBe('1');
  expect(ok(c.query(sender, { read: { addr } })).data).toBe(3);
  const before = c.contracts;
  expect(c.execute('bob', sender, { uncaught: { addr } }).error).toBe('Denied');
  expect(c.execute('bob', sender, { reject: { addr } }).error).toBe('rejected');
  expect(c.contracts).toEqual(before);
  ok(c.execute('bob', sender, { observe: { addr, by: 2 } }));
  ok(c.execute('bob', sender, { observe: { addr, by: 3 } }));
  expect(c.state(sender).calls).toBe(2);
  ok(c.execute('bob', sender, { accept: { addr } }));
  expect(c.state(sender).reason).toBe('execute');
  expect(c.state(addr).n).toBe(6);
  expect(c.replay().history).toEqual(c.history);
});

test('bank balance, burn and block environment', () => {
  const c = new Chain();
  c.account('bob', [coin('6')]);
  const addr = deploy(
    c,
    `contract Till {
    #instantiate() {}
    exec #burn() { exec! Bank.#burn([Coin(2,"uink")]); }
    query #cash() -> Coin { return query! Bank.#balance($env.contract.address,"uink"); }
    query #all() -> List[Coin] { return query! Bank.#all_balances($env.contract.address); }
    query #supply() -> Coin { return query! Bank.#supply("uink"); }
    query #height() -> U64 { return $env.block.height; }
    query #time() -> U64 { return $env.block.time.seconds(); }
  }`
  );
  ok(c.send('bob', addr, [coin('5')]));
  c.advanceBlock(35);
  ok(c.execute('bob', addr, { burn: {} }));
  expect(ok(c.query(addr, { cash: {} })).data).toEqual(coin('3'));
  expect(ok(c.query(addr, { all: {} })).data).toEqual([coin('3')]);
  expect(ok(c.query(addr, { supply: {} })).data).toEqual(coin('4'));
  expect(ok(c.query(addr, { height: {} })).data).toBe(2);
  expect(ok(c.query(addr, { time: {} })).data).toBe(1700000035);
});

test('contract errors cannot hide unsupported operations, even with an error reply', () => {
  expect(() =>
    inspect('contract X { query #x() { $state.n = 1; return 2; } }')
  ).toThrow(/Queries/);
  const c = new Chain();
  const addr = deploy(
    c,
    child.replace('emit event(by=by);', 'exec! Exchange.#trade(by);')
  );
  const sender = deploy(c, parent);
  c.account('alice', [coin('2')]);
  ok(c.send('alice', sender, [coin('2')]));
  const tx = c.execute('bob', sender, { fire: { addr, by: 1 } });
  expect(tx.error).toContain('Unsupported');
  expect(c.source(addr).slice(tx.span!.start, tx.span!.end)).toContain(
    'Exchange.#trade'
  );
  expect(c.state(sender).tries).toBe(0);
  expect(c.balance(addr, 'uink')).toBe('0');
  expect(c.state(addr).n).toBe(1);
  expect(() => inspect('contract X {\n  exec #bad( { }')).toThrow(EngineError);
});

test('map keys are data, including prototype names', () => {
  const c = new Chain();
  const addr = deploy(c, example('cw721-nft', 'CW721Nft'), {
    name: 'NFT',
    symbol: 'NFT',
  });
  for (const key of ['__proto__', 'constructor', 'toString']) {
    const nft = { token_id: key, owner: 'alice', token_uri: 'ipfs://' + key };
    ok(c.execute('alice', addr, { mint: nft }));
    expect(c.state(addr).tokens[key].owner).toBe('alice');
  }
  expect(c.replay().state(addr)).toEqual(c.state(addr));
});

test('TerraSwap factory, nested instantiation replies and a native swap', () => {
  const c = new Chain();
  const src = (name: string) => example('terraswap', name);
  // The embeddable API accepts one source. Inline the project's shared
  // record definitions at the import site in the two dependent sources.
  const common = src('common');
  for (const n of ['Token', 'Pair', 'Factory'])
    c.storeCode(src('Terraswap' + n).replace(/^import .*$/m, common));
  c.account('alice', [coin('110000', 'uaaa'), coin('400000', 'ubbb')]);
  ok(c.instantiate('alice', 3, { pair_code_id: 2, token_code_id: 1 }));
  const infos = ['uaaa', 'ubbb'].map((denom) => ({ native_token: { denom } }));
  const created = ok(
    c.execute('alice', 'contract0', { create_pair: { asset_infos: infos } })
  );
  expect(created.events.map((e) => e.type)).toEqual([
    'execute',
    'instantiate',
    'instantiate',
    'reply',
    'reply',
    'wasm-create_pair',
  ]);
  expect(c.state('contract1').pair_info.liquidity_token).toBe('contract2');
  const assets = infos.map((info, i) => ({
    info,
    amount: i ? '400000' : '100000',
  }));
  const funds = assets.map(({ info, amount }) =>
    coin(amount, info.native_token.denom)
  );
  ok(c.execute('alice', 'contract1', { provide_liquidity: { assets } }, funds));
  const offer_asset = { info: infos[0], amount: '10000' };
  const before = c.contracts;
  expect(
    c.execute('alice', 'contract1', { swap: { offer_asset } }, [
      coin('10000', 'uaaa'),
    ]).error
  ).toBe('Slippage');
  expect(c.contracts).toEqual(before);
  ok(
    c.execute(
      'alice',
      'contract1',
      { swap: { offer_asset, max_spread: '0.1' } },
      [coin('10000', 'uaaa')]
    )
  );
  expect(c.balance('alice', 'ubbb')).toBe('36254');
  expect(ok(c.query('contract1', { pool: {} })).data.total_share).toBe(
    '200000'
  );
});

test('Binary serialization preserves full-width integers and reply protobuf fields', () => {
  const c = new Chain();
  const child = deploy(
    c,
    `contract Echo {
    #instantiate() {}
    exec #echo(n: U64) { $res.data = serialize!(n); }
  }`
  );
  const caller = deploy(
    c,
    `contract Caller {
    state { received: Binary; failed: Bool }
    enum Msg { #Echo(n: U64) }
    #instantiate() { $state.failed = false; }
    exec #call(target: String, n: U64) {
      let msg = serialize!(Msg.#Echo(n));
      send Wasm::Execute {contract_addr: target, msg: msg} reply(env, events, data) on success {
        $state.received = $data;
      }
    }
    exec #bad(target: String, payload: Binary) {
      exec! Wasm.#execute(target, payload).reply_on_error(id=1);
    }
    reply.error failed() { $state.failed = true; }
  }`
  );
  const n = String(2n ** 64n - 1n);
  const tx = ok(c.execute('alice', caller, { call: { target: child, n } }));
  expect(tx.messages[0].id).toBe(2);
  expect(atob(c.state(caller).received)).toEqual(
    String.fromCharCode(10, n.length) + n
  );
  ok(
    c.execute('alice', caller, {
      bad: { target: child, payload: btoa('invalid') },
    })
  );
  expect(c.state(caller).failed).toBe(true);
});

test('loop destructuring, branch values and a located unsupported closure', () => {
  const c = new Chain();
  const source = example('lang-features', 'ControlFlow');
  const addr = deploy(c, source);
  const tx = ok(c.execute('alice', addr, { loops: {} }));
  expect(
    tx.trace.some((s) => s.locals.asset_name === 'a' && s.locals.amount === '1')
  ).toBe(true);
  expect(c.state(addr).acc).toBe('25');
  ok(c.execute('alice', addr, { branches: { cond: true, x: '80' } }));
  expect(c.state(addr).acc).toBe('57');
  const unsupported = c.execute('alice', addr, { closures: {} });
  expect(unsupported.error).toContain('Unsupported ClosureExpr');
  expect(source.slice(unsupported.span!.start, unsupported.span!.end)).toBe(
    '|x| x + 1'
  );
  expect(c.state(addr).acc).toBe('57');
});

test('a query cannot write through a helper, recursive calls stop and return a span', () => {
  const c = new Chain();
  const addr = deploy(
    c,
    `contract Recursive {
    state { count: U32 }
    #instantiate() { $state.count = 0; }
    fn write!(mut $state) -> U32 { $state.count = 3; return 3; }
    query #indirect() -> U32 { return $.write!(); }
    exec #again() { $state.count += 1; delegate_exec! #again(); }
  }`
  );
  const saved = c.snapshot();
  expect(c.query(addr, { indirect: {} }).error).toContain('Queries cannot');
  expect(c.snapshot()).toBe(saved);
  const tx = c.execute('alice', addr, { again: {} });
  expect(tx.error).toContain('simulation limit');
  expect(tx.span!.line).toBe(6);
  expect(c.state(addr).count).toBe(0);
});

test('helper writes appear before the assignment that uses the return value', () => {
  const c = new Chain();
  const addr = deploy(
    c,
    `contract Writes {
    state { n: U32 }
    #instantiate() { $state.n = 0; }
    fn bump!(mut $state) -> U32 {
      $state.n += 1;
      return 2;
    }
    exec #run() { $state.n = $.bump!(); }
  }`
  );
  const tx = ok(c.execute('alice', addr, { run: {} }));
  expect(
    tx.trace.flatMap((s) => s.diff).map((d) => [d.before, d.after])
  ).toEqual([
    [0, 1],
    [1, 2],
  ]);
});

test('named arguments use the receiving signature for wide integers', () => {
  const c = new Chain();
  const addr = deploy(
    c,
    `contract Receiver {
    state { paid: U128 }
    #instantiate() { $state.paid = 0; }
    exec #record(amount: U128) { $state.paid += amount; }
  }`
  );
  const sender = deploy(
    c,
    `contract Sender {
    #instantiate() {}
    exec #pay(target: Addr) { exec! Receiver(target).#record(amount=7); }
  }`
  );
  const tx = ok(c.execute('alice', sender, { pay: { target: addr } }));
  expect(tx.messages[0].msg).toEqual({ record: { amount: '7' } });
  expect(c.state(addr).paid).toBe('7');
});
