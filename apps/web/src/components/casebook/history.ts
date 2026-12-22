import type { Chain } from '../../../../../packages/engine';
import { type Frame } from '../../../../../packages/viz';
import type { Transaction, Contract } from '../../../../../packages/engine/api';
import type { Trial } from './cases';

type Readings = Frame['values'];

export function receipt(tx: Transaction, contracts: Contract[], before: Readings, after: Readings) {
  const calls = tx.trace
    .filter((step) => step.kind.endsWith('Defn'))
    .map((step) => ({
      address: step.address,
      contract: contracts.find((c) => c.address === step.address)?.name ?? step.address,
      kind: step.kind.replace('Defn', '').toLowerCase(),
      handler: step.handler,
      depth: step.depth,
    }));
  return {
    id: tx.id,
    height: tx.block.height,
    sender: tx.sender,
    ok: tx.ok,
    error: tx.error,
    request: JSON.stringify({ msg: tx.msg, funds: tx.funds }, null, 2),
    before,
    after,
    calls,
  };
}
export type Receipt = ReturnType<typeof receipt>;

// A gallery frame advances the height after every transaction. Workshop takes
// several votes in one block, so replay its actual session including block changes.
export function workshop(chain: Chain) {
  const history: Transaction[] = chain.transactions;
  function read(position: number, proposal_id: number) {
    chain.restore(position);
    const query = (address: string, msg: object) => {
      const result = chain.query(address, msg);
      if (!result.ok) throw Error(result.error);
      return result.data;
    };
    const p = query('contract3', { proposal: { proposal_id } }).proposal;
    return {
      ['Proposal ' + proposal_id]: p.status,
      'Opening block': String(p.start_height),
      'Eligible weight': p.total_power,
      'Yes weight': p.votes.yes,
      'Meeting day': query('contract0', { get_item: { key: 'meeting' } }).item ?? 'Unset',
    };
  }
  return ({ step }: Trial) => {
    const tx = history.find((t) => t.id === step)!;
    const id = (tx.msg.vote ?? tx.msg.execute).proposal_id;
    const before = read(tx.position - 1, id);
    const after = read(tx.position, id);
    return receipt(tx, chain.contracts, before, after);
  };
}
