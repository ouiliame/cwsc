import { readFileSync } from 'node:fs';
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');

export const note = 'Local TX mock. Alice paid 20 ubbb for one ticket. Burn it to receive 20 ubbb back. The mock holds the returned uaaa and records zero supply.';
const ticket = [{ denom: 'uaaa', amount: '1000000' }];
const payment = [{ denom: 'ubbb', amount: '20' }];
const one = { number_of_tickets: '1' };
const ready = { new_state: 'UndelegationCompletedTokensCanBeBurned' };
export const config = {
  creator: 'alice', sender: 'alice', suggest: 'burn_tickets',
  args: {
    'instantiate/instantiate': {
      ticket_token_symbol: 'TICKET', core_denom: 'ubbb', validator_address: 'validator',
      total_tickets: '1', ticket_price: '20', max_tickets_per_user: '1',
    },
    'exec/buy_ticket': one, 'exec/burn_tickets': one, 'exec/update_draw_state': ready,
    'exec/set_undelegation_timestamp': { timestamp: 100 },
    'query/get_user_number_of_tickets': { address: 'alice' },
  },
  funds: { 'instantiate/instantiate': ticket, 'exec/buy_ticket': payment, 'exec/burn_tickets': ticket },
  dependencies: [{ source: read('example/MockToken.cws'), init: {} }],
  setup: [
    { name: 'buy_ticket', sender: 'alice', args: one, funds: payment },
    { name: 'update_draw_state', sender: 'alice', args: ready },
  ],
};

// Inline the typed package for the single-file editor. The fixture accepts TICKET only.
const binding = read('bindings/src/lib.cws');
const functions = binding.slice(binding.indexOf('{') + 1, binding.lastIndexOf('}'));
export const source = '// CWFiddle only. ' + note + '\n' + read('src/Tickets.cws')
  .replace(/^import .*\n/, '')
  .replace('contract Tickets extends FungibleToken {', `contract Tickets {
  enum Mock { #Issue(data: Binary), #Mint(data: Binary), #Burn(data: Binary), #Supply {} }

  query #mock_supply() -> U128 { return query! Wasm.#smart[U128]("contract0", Mock.#Supply()); }
  query #payment_balance() -> U128 {
    let balance = query! Bank.#balance($state.owner, $state.core);
    return balance.amount;
  }
  ${functions}`)
  .replace('ticket_token_symbol.to_lowercase()', '"ticket"')
  .replace('"{subunit}-{issuer}"', '"uaaa"')
  .replace('Stargate.#send("/coreum.asset.ft.v1.MsgIssue", data)',
    'Wasm.#execute("contract0", serialize!(Mock.#Issue(data)))')
  .replace(/Stargate\.#send\("\/coreum\.asset\.ft\.v1\.Msg(Mint|Burn)", data\)/g,
    'Wasm.#execute("contract0", serialize!(Mock.#$1(data)), [Coin(units, $state.denom)])');
