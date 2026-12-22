// The same transactions run in Node and in the browser page. Expected values
// come from packages/compiler/tests/behavior/tests/{contracts,terraswap}.rs.
export function check(condition, description) {
  if (!condition) throw Error(description);
}

export function exercise(Chain, sources, report = () => {}, includeTerraSwap = true) {
  function ok(result) {
    check(result.ok, result.error);
    return result;
  }
  function rejects(result, error) {
    check(
      !result.ok && result.error === error && !result.events.length,
      'Expected ' + error + ', got ' + JSON.stringify(result)
    );
  }
  const c = new Chain();
  const coin = (denom, amount) => ({ denom, amount: String(amount) });
  c.account('alice', [
    coin('uatom', 100),
    coin('uosmo', 50),
    coin('uaaa', 1000000),
    coin('ubbb', 1000000),
  ]);
  const store = (id) => c.storeCode(sources[id]);
  const instantiate = (id, msg) => ok(c.instantiate('owner', store(id), msg)).address;
  const query = (address, msg) => ok(c.query(address, msg)).data;
  const execute = (sender, address, msg, funds) => ok(c.execute(sender, address, msg, funds));

  const counter = instantiate('counter', {});
  rejects(c.execute('alice', counter, { decrement: {} }), 'CountIsZeroError');
  execute('alice', counter, { increment: {} });
  rejects(c.execute('alice', counter, { reset: { count: 42 } }), 'Unauthorized');
  check(
    query(counter, { count: {} }) === 1 && c.state(counter).owner === 'owner',
    'Counter rollback'
  );
  execute('owner', counter, { reset: { count: 42 } });
  execute('alice', counter, { decrement: {} });
  check(query(counter, { count: {} }) === 41, 'Reset and decrement');
  report('Counter', 'The owner reset the count to 42. Alice decremented it to 41.');

  const token = instantiate('cw20', {
    name: 'Test',
    symbol: 'TST',
    decimals: 6,
    initial_amount: 100,
  });
  const transfer = (amount) => ({ transfer: { recipient: 'alice', amount } });
  const mint = { mint: { recipient: 'alice', amount: 5 } };
  rejects(c.execute('alice', token, transfer(1)), 'InsufficientFunds');
  rejects(c.execute('owner', token, transfer(0)), 'InvalidZeroAmount');
  const receipt = execute('owner', token, transfer(30));
  check(
    receipt.events.some((e) => e.type === 'wasm-transfer'),
    'Transfer event'
  );
  execute('owner', token, transfer(12));
  execute('alice', token, transfer(9));
  rejects(c.execute('alice', token, mint), 'Unauthorized');
  execute('owner', token, mint);
  rejects(c.execute('alice', token, { burn: { amount: 48 } }), 'InsufficientFunds');
  execute('alice', token, { burn: { amount: 10 } });
  check(
    query(token, { balance: { address: 'alice' } }) === 37 &&
      query(token, { token_info: {} }).total_supply === 95,
    'Token accounting'
  );
  report('CW20', 'Alice holds 37 of the 95 remaining tokens.');

  const nft = instantiate('cw721', { name: 'Catalogue', symbol: 'ART' });
  const item = { token_id: 'one' };
  const mintNft = { mint: { ...item, owner: 'alice', token_uri: 'ipfs://one' } };
  const give = { transfer_nft: { ...item, recipient: 'bob' } };
  rejects(c.execute('alice', nft, mintNft), 'Unauthorized');
  execute('owner', nft, mintNft);
  rejects(c.execute('owner', nft, mintNft), 'AlreadyMinted');
  rejects(c.execute('bob', nft, give), 'Unauthorized');
  execute('alice', nft, give);
  const record = query(nft, { owner_of: item });
  check(record.owner === 'bob' && record.token_uri === 'ipfs://one', 'NFT metadata');
  execute('bob', nft, { burn: item });
  check(
    query(nft, { num_tokens: {} }) === 0 && !c.query(nft, { owner_of: item }).ok,
    'NFT removal'
  );
  report('CW721', 'Bob received the token with its original URI, then burned it.');

  const swap = instantiate('atomic-swap', { allowed_denom: 'uatom' });
  const deposit = { deposit: {} },
    withdraw = { withdraw: {} },
    funds = [coin('uatom', 37)];
  rejects(c.execute('alice', swap, deposit, [coin('uosmo', 1)]), 'InvalidDenom');
  check(c.balance('alice', 'uosmo') === '50', 'Denomination rollback');
  const payment = execute('alice', swap, deposit, funds);
  check(
    payment.events.some(
      (e) =>
        e.type === 'wasm-swap_initiated' &&
        e.attributes.some((a) => a.key === 'amount' && a.value === '37')
    ),
    'Deposit event'
  );
  rejects(c.execute('alice', swap, deposit, funds), 'DepositPending');
  rejects(c.execute('alice', swap, withdraw), 'Unauthorized');
  check(
    c.balance('alice', 'uatom') === '63' && c.balance(swap, 'uatom') === '37',
    'Deposit balances'
  );
  check(query(swap, { cache: {} }).sender_address === 'alice', 'Deposit cache');
  const paid = execute('owner', swap, withdraw);
  check(paid.messages[0].kind === 'send' && paid.messages[0].target === 'alice', 'Bank send');
  rejects(c.execute('owner', swap, withdraw), 'NoDeposit');
  check(
    c.balance('alice', 'uatom') === '100' && c.balance(swap, 'uatom') === '0',
    'Refund balances'
  );
  report('AtomicSwap', 'The bank returned 37 uatom to Alice. A second withdrawal failed.');

  const inherited = instantiate('inheritance', {});
  execute('alice', inherited, { advance: {} });
  check(query(inherited, { base_value: {} }) === 12, 'Inherited method');
  report('Inheritance', 'The inherited handler used the child’s step of 2.');

  if (!includeTerraSwap) return c;
  const token_code_id = store('terraswap-token'),
    pair_code_id = store('terraswap-pair');
  const factory = instantiate('terraswap-factory', { pair_code_id, token_code_id });
  const asset_infos = ['uaaa', 'ubbb'].map((denom) => ({ native_token: { denom } }));
  const create = { create_pair: { asset_infos } };
  const tx = execute('alice', factory, create);
  check(tx.trace.filter((s) => s.kind === 'reply').length === 2, 'Nested replies');
  const { contract_addr: pair, liquidity_token: lp } = query(factory, {
    pair: { asset_infos: [...asset_infos].reverse() },
  });
  check(query(lp, { minter: {} }).minter === pair, 'Liquidity token minter');
  rejects(c.execute('alice', factory, create), 'DuplicatePair');
  const asset = (i, n) => ({ info: asset_infos[i], amount: String(n) });
  execute(
    'alice',
    pair,
    {
      provide_liquidity: {
        assets: [asset(1, 400000), asset(0, 100000)],
        slippage_tolerance: '0.01',
      },
    },
    [coin('uaaa', 100000), coin('ubbb', 400000)]
  );
  check(query(lp, { balance: { address: 'alice' } }).balance === '200000', 'LP supply');
  const trade = (limit) => ({ swap: { offer_asset: asset(0, 10000), max_spread: limit } });
  const before = JSON.stringify([c.accounts, c.contracts]);
  const failed = c.execute('alice', pair, trade('0.001'), [coin('uaaa', 10000)]);
  check(
    !failed.ok &&
      failed.trace.some((t) => t.depth > 0) &&
      JSON.stringify([c.accounts, c.contracts]) === before,
    'Nested rollback'
  );
  execute('alice', pair, trade('0.10'), [coin('uaaa', 10000)]);
  check(c.balance('alice', 'ubbb') === '636254', 'Native swap payout');
  report('TerraSwap', 'The factory registered the pair. A trade paid Alice 36,254 ubbb.');
  return c;
}
