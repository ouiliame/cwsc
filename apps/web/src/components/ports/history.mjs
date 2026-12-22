import { Chain } from '@cwscript/engine';

import { receipt } from './receipt.mjs';

export function workshop(session) {
  const { log, pin } = session.chains[0];
  const chain = Chain.importJSON(log);
  const query = (address, message) => {
    const result = chain.query(address, message);
    if (!result.ok) throw Error(result.error);
    return result.data;
  };
  const history = chain.transactions;
  if (JSON.stringify(history.map(tx => tx.ok)) !== JSON.stringify(session.expected.accepted))
    throw Error('The interpreter disagrees with the saved DAO vote. Check the session version.');
  const frames = history.map(tx => {
    chain.restore(tx.position);
    const members = query('contract2', { list_members: {} }).members;
    const proposals = query('contract3', { list_proposals: {} }).proposals;
    const action = tx.kind === 'instantiate' ? 'instantiate' : Object.keys(tx.msg)[0];
    const id = tx.msg[action]?.proposal_id;
    return {
      ...receipt(tx), label: action + (id ? ' #' + id : ''), members,
      proposals: proposals.map(({ id, proposal: p }) => ({
        id, title: p.title, status: p.status, total: p.total_power, start: p.start_height, ...p.votes,
      })),
      meeting: query(pin.address, pin.msg).item,
    };
  });
  if (JSON.stringify(query('contract3', { list_proposals: {} })) !== JSON.stringify(session.expected.proposals))
    throw Error('The final proposal list differs from the saved session.');
  return frames;
}
