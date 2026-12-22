// Replay the DAO in the same interpreter that CWFiddle uses.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chain, type Result } from '../../../packages/engine';
import type { Session } from '../../../apps/web/src/components/studio/types';

const read = (name: string) => readFileSync(join(import.meta.dir, name), 'utf8');
const files = ['SingleChoice', 'DaoCore', 'GroupVoting', 'MemberGroup'].map((stem) => ({
  name: stem + '.cws',
  source: read('src/' + stem + '.cws'),
}));
const encode = (msg: object) => Buffer.from(JSON.stringify(msg)).toString('base64');
const chain = new Chain({ chainId: 'membership', height: 100 });
for (const account of ['alice', 'bob', 'carol', 'admin']) chain.account(account, []);
const [single, coreCode, cw4, groupCode] = files.map((file) => chain.storeCode(file.source));
const moduleInfo = (code_id: number, label: string, msg: object) => ({
  code_id,
  label,
  msg: encode(msg),
  admin: { core_module: {} },
});
function check(result: Result, ok = true) {
  if (result.ok !== ok) {
    const span = result.span ?? result.trace.at(-1)?.span;
    throw Error(
      JSON.stringify({
        error: result.error ?? 'Expected rejection',
        span,
        address: result.address,
        last: result.trace.slice(-5).map((s) => [s.address, s.handler, s.span.line, s.error]),
      }),
    );
  }
  return result;
}
const query = (address: string, msg: object) => check(chain.query(address, msg)).data;
const send = (actor: string, address: string, msg: object, ok = true) =>
  check(chain.execute(actor, address, msg), ok);
const core = check(
  chain.instantiate(
    'admin',
    coreCode,
    {
      name: 'Workshop',
      description: 'Members vote on changes to the workshop.',
      automatically_add_cw20s: false,
      automatically_add_cw721s: false,
      voting_module_instantiate_info: moduleInfo(cw4, 'Voting power', {
        group_contract: {
          new: {
            cw4_group_code_id: groupCode,
            initial_members: [
              { addr: 'alice', weight: 2 },
              { addr: 'bob', weight: 1 },
            ],
          },
        },
      }),
      proposal_modules_instantiate_info: [
        moduleInfo(single, 'Proposals', {
          threshold: { absolute_percentage: { percentage: { majority: {} } } },
          max_voting_period: { height: 10 },
          only_members_execute: true,
          allow_revoting: false,
          pre_propose_info: { anyone_may_propose: {} },
          close_proposal_on_execution_failure: false,
        }),
      ],
    },
    { label: 'Workshop' },
  ),
).address;
const voting = query(core, { voting_module: {} });
const group = query(voting, { group_contract: {} });
const proposals = query(core, { proposal_modules: {} })[0].address;
assert.deepEqual(query(group, { admin: {} }), { admin: core });
assert.equal(query(core, { dump_state: {} }).proposal_modules[0].address, proposals);
assert.equal(query(core, { dao_u_r_i: {} }).dao_uri, null);
assert.equal(query(proposals, { dao: {} }), core);
const wasm = (contract_addr: string, msg: object) => ({
  wasm: { execute: { contract_addr, msg: encode(msg), funds: [] } },
});
function propose(title: string, description: string, msgs: object[]) {
  const id = query(proposals, { next_proposal_id: {} });
  send('bob', proposals, { propose: { title, description, msgs } });
  return id;
}
const proposal = (proposal_id: number) => query(proposals, { proposal: { proposal_id } }).proposal;
const vote = (actor: string, proposal_id: number, vote: string, ok = true) =>
  send(actor, proposals, { vote: { proposal_id, vote } }, ok);
const execute = (actor: string, proposal_id: number, ok = true) =>
  send(actor, proposals, { execute: { proposal_id } }, ok);
const item = () => query(core, { get_item: { key: 'meeting' } }).item;
const meeting = (value: string) => wasm(core, { set_item: { key: 'meeting', value } });

chain.advanceBlock();
const start = chain.block.height;
const change = { update_members: { add: [{ addr: 'carol', weight: 5 }], remove: ['alice'] } };
const membership = propose('Change membership', 'Replace Alice with Carol, who has weight 5.', [
  wasm(group, change),
]);
const day = propose('Set the meeting day', 'Meet on Tuesday.', [meeting('Tuesday')]);
assert.equal(proposal(day).total_power, '3');
send('alice', group, change, false);
send('alice', core, { execute_proposal_hook: { msgs: [wasm(group, change)] } }, false);
vote('alice', membership, 'yes');
assert.equal(proposal(membership).status, 'passed');
execute('bob', membership);
assert.equal(proposal(membership).status, 'executed');
execute('bob', membership, false);
assert.deepEqual(query(core, { total_power_at_height: { height: start } }), {
  power: '3',
  height: start,
});
assert.deepEqual(query(core, { total_power_at_height: {} }), { power: '6', height: start });

chain.advanceBlock();
for (const [address, old, current] of [
  ['alice', '2', '0'],
  ['bob', '1', '1'],
  ['carol', '0', '5'],
]) {
  assert.equal(query(core, { voting_power_at_height: { address, height: start } }).power, old);
  assert.equal(query(core, { voting_power_at_height: { address } }).power, current);
}
const move = propose('Move the meeting', 'Meet on Friday instead.', [meeting('Friday')]);
assert.equal(proposal(move).total_power, '6');
vote('carol', day, 'yes', false);
vote('alice', day, 'yes');
assert.equal(item(), null);
execute('alice', day);
assert.equal(item(), 'Tuesday');
vote('carol', move, 'no');
assert.equal(proposal(move).status, 'rejected');
execute('bob', move, false);
const batch = propose('Change two settings', 'The second action removes a missing item.', [
  meeting('Monday'),
  wasm(core, { remove_item: { key: 'missing' } }),
]);
vote('carol', batch, 'yes');
execute('carol', batch, false);
assert.equal(item(), 'Tuesday');
assert.equal(proposal(batch).status, 'passed');
const deadline = proposal(move).expiration.at_height;
assert.equal(deadline, start + 11);
for (let h = chain.block.height; h < deadline; h++) chain.advanceBlock();
send('bob', proposals, { close: { proposal_id: move } });
// A compact pin keeps the state change legible as the reader rewinds the chain.
const pin = { address: core, msg: { get_item: { key: 'meeting' } } };
const finalList = query(proposals, { list_proposals: {} });
const statuses = ['executed', 'executed', 'closed', 'passed'];
assert.deepEqual(
  finalList.proposals.map((x: { proposal: { status: string } }) => x.proposal.status),
  statuses,
);

const session: Session = {
  version: 1,
  files,
  current: 0,
  selected: 0,
  chains: [{ name: 'Workshop', mode: 'interpreter', log: chain.exportJSON(), pin }],
};
// The native comparison uses this exact history and the complete list response.
const expected = {
  accepted: chain.transactions.map((tx) => tx.ok),
  proposals: finalList,
};
const json =
  JSON.stringify(
    { ...session, expected, licenses: [read('LICENSE'), read('LICENSE-cw-plus')] },
    null,
    2,
  ) + '\n';
const name = 'dao-dao.cwfiddle.json';
if (process.argv.includes('--write')) writeFileSync(join(import.meta.dir, name), json);
else
  assert.ok(read(name) === json, 'Session has changed. Run session.ts --write to regenerate it.');
const replay = Chain.importJSON(JSON.parse(read(name)).chains[0].log);
assert.deepEqual(replay.contracts, chain.contracts);
assert.deepEqual(
  replay.transactions.map((tx) => tx.ok),
  chain.transactions.map((tx) => tx.ok),
);
assert.deepEqual(check(replay.query(pin.address, pin.msg)).data, { item: 'Tuesday' });
assert.deepEqual(check(replay.query(proposals, { list_proposals: {} })).data, finalList);
// Verify the exact Explorer positions used in the guide. A failed transaction
// must leave the pin unchanged even though its trace contains attempted writes.
const history = replay.transactions;
assert.deepEqual(
  history.filter((tx) => !tx.ok).map((tx) => tx.error),
  [
    'Admin required',
    'Unknown proposal module',
    'Proposal has not passed',
    'No voting power',
    'Proposal has not passed',
    'Missing key',
  ],
);
for (const [id, value] of [
  [11, null],
  [12, 'Tuesday'],
  [17, 'Tuesday'],
] as const) {
  replay.restore(history.find((tx) => tx.id === id)!.position);
  assert.deepEqual(check(replay.query(pin.address, pin.msg)).data, { item: value });
}
console.log({
  core,
  voting,
  group,
  proposals,
  transactions: history.length,
  statuses,
  meeting: item(),
});
