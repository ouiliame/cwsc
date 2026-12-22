import { readFileSync } from 'node:fs';

const sample = name => readFileSync('samples/' + name + '.cws', 'utf8').trimEnd();
const coin = (denom, amount) => ({ denom, amount: String(amount) });
const give = coin('uatom', 37), want = coin('uosmo', 12);
const child = { source: sample('reference/src/Tally') };
const tally = { ...child, init: {} };
const token = { source: sample('examples/CW20Token'),
  init: { name: 'Tickets', symbol: 'TIX', decimals: 0, initial_amount: 100 } };
const deploy = { code_id: 1, init: 'e30=' };
const asset = (denom, amount) => ({ info: { native_token: { denom } }, amount: String(amount) });
const offer = asset('uaaa', 10000);
const deposit = { assets: [asset('uaaa', 100000), asset('ubbb', 400000)] };
const liquidity = [coin('uaaa', 100000), coin('ubbb', 400000)];
const id = 'instantiate/instantiate';
const args = {
  Counter: { start: 7 }, Access: { deadline: 42 }, Addresses: { owner: 'alice' },
  Callback: { target: 'missing', request: 'e30=' },
  Coordinates: { x: 3, y: 8 }, Dispatch: { target: 'contract0', request: btoa('{"increment":{}}') },
  Envelope: { text: 'First note' }, Factory: deploy,
  Inventory: { first: { id: 1, weight: '42', tags: ['ink'], code: [1, 2], memo: null } },
  Library: { first: { name: 'Almanac' } }, Pairs: { id: 1, name: 'Ink' }, Quota: { limit: 10 },
  Reading: { initial: 7 }, Records: { id: 7, label: 'seven' }, Recovery: { n: 0 },
  Remote: { tally: 'contract0' }, Threshold: { value: 5 }, TokenView: { token: 'contract0' },
  'examples/Counter': { count: 7 }, 'story/Counter': { count: 7 },
  'story/Relay': { token: 'contract0' }, Escrow: { want }, Swap: { want },
  'examples/AtomicSwap': { allowed_denom: 'uatom' }, 'examples/CW20Token': token.init,
  'examples/CW721Nft': { name: 'Prints', symbol: 'INK' },
  'examples/Nameservice': { purchase_price: give, transfer_price: want },
  TerraswapPair: { asset_infos: deposit.assets.map(a => a.info), token_code_id: 1, asset_decimals: [6,6] },
};
const nft = { token_id: 'one', owner: 'alice', token_uri: 'ipfs://one' };
const recipient = { recipient: 'alice', amount: 30 };
const calls = {
  'exec/arrive': { seat: 7 }, 'query/contains': { span: { low: 1, high: 9 }, n: 4 },
  'query/first': { a: 0, b: 8 }, 'exec/set': { value: 12 }, 'query/label': { number: 7 },
  'query/whole_groups': { item_count: 2500 }, 'exec/set_note': { text: 'First note' },
  'exec/move_by': 2, 'query/share': { part: '7', total: '2' }, 'query/whole': { value: '3' },
  'query/above': { limit: 5 }, 'query/defaulted': { n: 0 }, 'query/balance': { denom: 'uatom' },
  'query/passes': { minimum: 19 }, 'query/yes': { votes: [true, false, true] },
  'exec/create': deploy, 'exec/statement': { v: 0 }, 'exec/expression': { v: 0 }, 'exec/strict': { v: 4 },
  'exec/add_admin': { admin: 'alice' }, 'exec/remove_admin': { admin: 'alice' },
  'exec/transfer': recipient, 'exec/burn': { amount: 10 }, 'exec/mint': recipient,
  'exec/transfer_nft': { recipient: 'bob', token_id: 'one' }, 'query/owner_of': { token_id: 'one' },
  'exec/register': { name: 'iris' }, 'query/resolve': { name: 'iris' },
  'query/simulation': { offer_asset: offer }, 'exec/swap': { offer_asset: offer, max_spread: '0.10' },
  'query/reverse_simulation': { ask_asset: asset('ubbb', 36254) }, 'exec/provide_liquidity': deposit,
};
const options = {
  Counter: { sender: 'bob' }, 'examples/Counter': { sender: 'bob' },
  'story/Directory': { args: { 'exec/set': { flag: true } } },
  'story/Gauge': { args: { 'exec/record': { station: 7, units: '42' } } },
  'story/Relay': { dependencies: [token] }, TokenView: { dependencies: [token] },
  Factory: { dependencies: [child] }, 'story/Factory': { dependencies: [child] },
  Dispatch: { dependencies: [tally] }, Remote: { dependencies: [tally] },
  Relay: { funds: { 'exec/refund': [give] } },
  Swap: { sender: 'bob', funds: { [id]: [give], 'exec/take': [want] }, suggest: 'take' },
  Escrow: { funds: { [id]: [give] } },
  'examples/AtomicSwap': { creator: 'admin', funds: { 'exec/deposit': [give] }, suggest: 'withdraw',
    setup: [{ sender: 'alice', name: 'deposit', funds: [give] }] },
  'examples/CW20Token': { creator: 'admin', args: { 'query/balance': { address: 'alice' } } },
  'examples/CW721Nft': { creator: 'admin', sender: 'alice', suggest: 'transfer_nft',
    setup: [{ sender: 'admin', name: 'mint', args: nft }],
    args: { 'exec/mint': nft, 'exec/burn': { token_id: 'one' } } },
  'examples/CW1Whitelist': { creator: 'admin', suggest: 'remove_admin',
    setup: [{ sender: 'admin', name: 'add_admin', args: { admin: 'alice' } }] },
  'examples/Nameservice': { funds: { 'exec/register': [give] }, args: {
    'exec/transfer': { name: 'iris', recipient: 'bob' } } },
  TerraswapPair: { dependencies: [{ source: sample('examples/terraswap/src/TerraswapToken') }],
    funds: { 'exec/swap': [coin('uaaa', 10000)], 'exec/provide_liquidity': liquidity },
    setup: [{ sender: 'alice', name: 'provide_liquidity', args: deposit, funds: liquidity }],
    suggest: 'simulation' },
};

export function scenario(key, demo) {
  const custom = options[key] ?? {};
  const creator = custom.creator ?? 'alice';
  const config = { creator, sender: creator, funds: {}, ...custom,
    args: { ...calls, [id]: args[key] ?? {}, ...custom.args } };
  if (demo) {
    const first = demo.execute[0];
    config.args[id] = demo.init;
    config.funds[id] = demo.funds ?? [];
    config.sender = first?.sender ?? 'alice';
    config.suggest = Object.keys(first?.msg ?? demo.query)[0];
    for (const { msg, funds } of demo.execute) {
      const name = 'exec/' + Object.keys(msg)[0];
      config.args[name] = Object.values(msg)[0];
      config.funds[name] = funds ?? [];
    }
    config.args['query/' + Object.keys(demo.query)[0]] = Object.values(demo.query)[0];
  }
  return config;
}

// Keep the exact reference listing and its generated Rust together. Where the
// interpreter cannot execute that construct, show the smaller program it *does*
// run and label the change. Edits and Studio always see the displayed program.
const alternatives = {
  Bins: ['This version keeps the arrays and tuple. The interpreter cannot construct a map literal.',
    s => s.replace(/^( +tags:| +\$state.tags =).*\n/gm, '')],
  Factory: ['The interpreter can run the reply without the gas limit. It does not meter gas.',
    s => s.replace(/^ +@gas_limit.*\n/m, '')],
  Markers: ['The interpreter cannot store a unit type. This version records readiness with a Boolean.',
    s => s.replace('unit Ready;', '').replace('flag: Ready', 'flag: Bool').replace('= Ready', '= true')],
  Pairs: ['The interpreter needs concrete fields. Here the caller has chosen U32 and String.',
    s => s.replace('Pair[%T, %U]', 'Pair').replace('first: %T', 'first: U32')
      .replace('second: %U', 'second: String').replace('Pair[U32, String]', 'Pair')],
  Records: ['The interpreter can store the same two values in an unnamed tuple.',
    s => s.replace(/^tuple .*$/m, '').replace('last: Entry', 'last: (U32, String)').replace('Entry(id, label)', '[id, label]')],
  Recovery: ['The interpreter supports the try expression in the query. This version checks the input directly at creation.',
    s => s.replace(/try \{ check!\(n\); \} catch Zero [\s\S]*?\n    }\n  }/, '$state.accepted = n != 0;\n  }')],
  'story/Recovery': ['The interpreter can run a try expression. An explicit branch handles Bad in the statement example.',
    s => s.replace(/try \{\s+\$\.check!\(v\);\s+} catch Bad/, 'if v == 0').replace('$state.mark = 9;', '$.check!(v);\n      $state.mark = 9;')],
  Scale: ['The interpreter cannot apply a closure. This version calls the same function on each element by index.',
    s => s.replace('  query', '  fn twice(x: U32) -> U32 { return x * 2; }\n\n  query')
      .replace('items.map(|x| x * 2)', '[twice(items[0]), twice(items[1]), twice(items[2])]')],
  Vectors: ['The interpreter needs ordinary functions in place of methods and operator overloads.',
    () => `struct Offset(x: Int, y: Int)
contract Vectors {
  #instantiate() {}
  fn add(a: Offset, b: Offset) -> Offset {
    return Offset(a.x + b.x, a.y + b.y);
  }
  query #distance() -> Int {
    let v = add(Offset(1, 2), Offset(2, 2));
    return v.x * v.x + v.y * v.y;
  }
}`],
  Library: ['For this single-file run the imported record appears under its local name.',
    s => s.replace(/^import .+$/m, sample('reference/src/Catalog').replace('export struct Title', 'struct Book'))],
};

export function variant(key, source) {
  if (key === 'TerraswapPair') return {
    source: source.replace(/^import .*common.cws"$/m, '').trimStart() + '\n' + sample('examples/terraswap/src/common'),
    note: 'The editor includes the shared definitions below the pair. The simulation starts after both deposits.',
  };
  const alt = alternatives[key];
  return alt ? { source: alt[1](source).trim(), note: alt[0] } : { source };
}
