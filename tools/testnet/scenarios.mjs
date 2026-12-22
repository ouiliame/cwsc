import assert from 'node:assert/strict';

export const modules = {
  counter: ['examples/counter', 'Counter'],
  'cw20-token': ['examples/cw20-token', 'CW20Token'],
  'terraswap-token': ['examples/terraswap', 'TerraswapToken'],
  'terraswap-pair': ['examples/terraswap', 'TerraswapPair'],
  'member-group': ['ports/dao-dao', 'MemberGroup'],
  'group-voting': ['ports/dao-dao', 'GroupVoting'],
  'single-choice': ['ports/dao-dao', 'SingleChoice'],
  'dao-core': ['ports/dao-dao', 'DaoCore'],
};

const encode = msg => Buffer.from(JSON.stringify(msg)).toString('base64');
const moduleInfo = (code_id, label, msg) => ({
  code_id, label, msg: encode(msg), admin: { core_module: {} },
});

export async function run({ sender, store, create, send, query, child, advance, check }, suite, assets) {
  if (suite === 'basic') {
    await create('counter', await store('counter'), { count: 7 });
    await send('counter', { increment: {} });
    await check('counter', { count: {} }, 8);
    await create('cw20-token', await store('cw20-token'), {
      name: 'Test', symbol: 'TST', decimals: 6, initial_amount: 100,
    });
    await send('cw20-token', { burn: { amount: 10 } });
    await check('cw20-token', { balance: { address: sender } }, 90);
  } else if (suite === 'swap') {
    const lp = await store('terraswap-token');
    const pair = 'terraswap-pair';
    const asset_infos = assets.map(denom => ({ native_token: { denom } }));
    await create(pair, await store(pair), { asset_infos, token_code_id: lp, asset_decimals: [6, 6] });
    await child('terraswap-token', (await query(pair, { pair: {} })).liquidity_token);
    const asset = (i, amount) => ({ info: asset_infos[i], amount: String(amount) });
    const coin = (i, amount) => ({ denom: assets[i], amount: String(amount) });
    await send(pair, { provide_liquidity: { assets: [asset(0, 100000), asset(1, 400000)] } },
      [coin(0, 100000), coin(1, 400000)].sort((a,b) => a.denom < b.denom ? -1 : 1));
    await check('terraswap-token', { balance: { address: sender } }, { balance: '200000' });
    await send(pair, { swap: { offer_asset: asset(0, 10000), max_spread: '0.10' } }, [coin(0, 10000)]);
    await check(pair, { pool: {} }, {
      assets: [asset(0, 110000), asset(1, 363746)], total_share: '200000',
    });
  } else if (suite === 'dao') {
    const group = await store('member-group');
    const voting = await store('group-voting');
    const proposal = 'single-choice';
    const single = await store(proposal);
    const core = 'dao-core';
    const address = await create(core, await store(core), {
      name: 'Workshop', description: 'Members vote on workshop settings.',
      automatically_add_cw20s: false, automatically_add_cw721s: false,
      voting_module_instantiate_info: moduleInfo(voting, 'Voting power', {
        group_contract: { new: {
          cw4_group_code_id: group, initial_members: [{ addr: sender, weight: 1 }],
        } },
      }),
      proposal_modules_instantiate_info: [moduleInfo(single, 'Proposals', {
        threshold: { absolute_percentage: { percentage: { majority: {} } } },
        max_voting_period: { height: 1000 }, only_members_execute: true, allow_revoting: false,
        pre_propose_info: { anyone_may_propose: {} }, close_proposal_on_execution_failure: false,
      })],
    });
    await child('group-voting', await query(core, { voting_module: {} }));
    await child('member-group', await query('group-voting', { group_contract: {} }));
    await child(proposal, (await query(core, { proposal_modules: {} }))[0].address);
    await advance();
    const msg = encode({ set_item: { key: 'meeting', value: 'Tuesday' } });
    await send(proposal, { propose: {
      title: 'Set the meeting day', description: 'Meet on Tuesday.',
      msgs: [{ wasm: { execute: { contract_addr: address, msg, funds: [] } } }],
    } });
    await send(proposal, { vote: { proposal_id: 1, vote: 'yes' } });
    await send(proposal, { execute: { proposal_id: 1 } });
    await check(core, { get_item: { key: 'meeting' } }, { item: 'Tuesday' });
    await check(proposal, { proposal: { proposal_id: 1 } }, 'executed', ['proposal', 'status']);
    await check('member-group', { total_weight: {} }, { weight: 1 });
    await check('group-voting', { dao: {} }, address);
  } else throw Error('Unknown scenario');
}

export function select(data, path = []) {
  for (const field of path) data = data[field];
  assert.notEqual(data, undefined);
  return data;
}
