import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
export const note = 'Local Neutron mock. Registration 1 has a recorded balance of 8278104 uosmo. Query 2 to try an unknown registration.';
const registration = {
  connection_id: 'connection', update_period: 10,
  addr: 'osmo1yz54ncxj9csp7un3xled03q6thrrhy9cztkfzs', denoms: ['uosmo'],
};
export const config = {
  creator: 'alice', sender: 'alice', suggest: 'balance',
  args: {
    'instantiate/instantiate': {},
    'exec/register_balances_query': registration,
    'query/balance': { query_id: 1 },
  },
  funds: {},
  dependencies: [{ source: read('example/MockNeutron.cws'), init: {} }],
  setup: [{ name: 'register_balances_query', sender: 'alice', args: registration }],
};

// Wasm supplies the host reply in this simulation, so unwrap its envelope.
export const source = '// CWFiddle only. ' + note + '\n' + read('src/BalanceQuery.cws')
  .replace('contract BalanceQuery {', 'contract BalanceQuery {\n  enum Mock { #Register(data: Binary) }')
  .replace('Chain.#query[Host, Keys](request)', 'Wasm.#smart[Keys]("contract0", request)')
  .replaceAll('Chain.#query[Host, RemoteBalance](', 'Wasm.#smart[RemoteBalance]("contract0", ')
  .replace('Stargate.#send("/neutron.interchainqueries.MsgRegisterInterchainQuery", Proto.join(fields))',
    'Wasm.#execute("contract0", serialize!(Mock.#Register(Proto.join(fields))))')
  .replace('let id = Proto.read_uint64!(1, $data);',
    'let reply_data = Wasm.#execute.parse_response!($data);\n    let id = Proto.read_uint64!(1, reply_data.data ?? fail! "Missing mock ID");');
