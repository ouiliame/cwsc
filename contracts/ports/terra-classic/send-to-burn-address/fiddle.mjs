import { readFileSync } from 'node:fs';
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
export const note = 'Mock treasury and local bank. The sink receives 80 uaaa and 11 ubbb. The transfer changes only the simulation.';
export const config = {
  creator: 'alice', sender: 'bob', suggest: 'send_to_burn_account',
  args: { 'instantiate/instantiate': {}, 'exec/send_to_burn_account': {}, 'query/received': {} },
  funds: { 'instantiate/instantiate': [{ denom: 'uaaa', amount: '110' }, { denom: 'ubbb', amount: '111' }] },
  dependencies: [{ source: read('example/MockTreasury.cws'), init: {} }],
};

export const source = '// CWFiddle only. ' + note + '\n' + read('src/ClassicSender.cws')
  .replace('contract ClassicSender {', `contract ClassicSender {
  // Simulation only. Inspect the mock bank after sending.
  query #received() -> List[Coin] {
    return query! Bank.#all_balances(Addr.unchecked("terra1sk06e3dyexuq4shw77y3dsv480xv42mq73anxu"));
  }`)
  .replace('Chain.#query[TerraQueryWrapper, TaxRate](request)', 'Wasm.#smart[TaxRate]("contract0", request.query_data)')
  .replace('Chain.#query[TerraQueryWrapper, TaxCap](lookup)', 'Wasm.#smart[TaxCap]("contract0", lookup.query_data)');
