import type { Call, Description, Example, Snapshot, Coin, Mode } from './types';
import { $, esc, option, press, addressLink, snake } from './ui';
import { modes, tools } from './config';

const assetInfos = ['uaaa', 'ubbb'].map((denom) => ({ native_token: { denom } }));
const asset = (i: number, amount: string) => ({ info: assetInfos[i], amount });
const defaults: Record<string, unknown> = {
  allowed_denom: 'uatom',
  name: 'Sample',
  symbol: 'TST',
  decimals: 6,
  initial_amount: 100,
  token_id: 'one',
  token_uri: 'ipfs://one',
  owner: 'alice',
  recipient: 'bob',
  address: 'alice',
  minter: 'alice',
  amount: 10,
  pair_code_id: 'auto',
  token_code_id: 'auto',
  asset_infos: assetInfos,
  asset_decimals: [6, 6],
  assets: [asset(0, '100000'), asset(1, '400000')],
  offer_asset: asset(0, '10000'),
  ask_asset: asset(1, '1000'),
  max_spread: '0.10',
  spender: 'bob',
  denom: 'uaaa',
};
const defaultFunds: Record<string, string> = {
  deposit: '37 uatom',
  provide_liquidity: '100000 uaaa, 400000 ubbb',
  swap: '10000 uaaa',
};
type Param = Description['handlers'][number]['params'][number];
const typeOf = (p: Param) => p.type.replace(/\?$/, '');
const simple = (p: Param) => /^(U\d+|Int|String|Address|Addr|Bool|Dec|Binary)$/.test(typeOf(p));
function field(p: Param) {
  const initial =
    p.optional && p.name !== 'max_spread' ? '' : Object.hasOwn(defaults, p.name) ? defaults[p.name] : '';
  const value = typeof initial === 'object' ? JSON.stringify(initial) : String(initial);
  const attrs = `name="arg-${esc(p.name)}" aria-label="${esc(p.name)}" placeholder="${p.optional ? 'Optional' : simple(p) ? '' : 'JSON'}" ${p.optional ? '' : 'required'}`;
  const input = simple(p)
    ? `<input ${attrs} value="${esc(value)}">`
    : `<textarea rows="3" ${attrs}>${esc(value)}</textarea>`;
  return `<label>${esc(p.name)} <small>${esc(p.type)}${p.optional && !p.type.endsWith('?') ? '?' : ''}</small>${input}</label>`;
}
function fields(params: Param[]) {
  const extra = params.filter((p) => params.length > 2 && p.optional && p.name !== 'max_spread');
  const required = params.filter((p) => !extra.includes(p));
  const optional = extra.length
    ? `<details><summary>Optional fields · ${extra.length}</summary>${extra.map(field).join('')}</details>`
    : '';
  return required.map(field).join('') + optional;
}

function parse(p: Param, value: string) {
  if (value === 'auto' && ['token_code_id', 'pair_code_id'].includes(p.name)) return value;
  if (!simple(p) || typeOf(p) === 'Bool') {
    try {
      return JSON.parse(value);
    } catch {
      throw Error(p.name + ' needs valid JSON.');
    }
  }
  if (/^(U\d+|Int)$/.test(typeOf(p))) {
    if (!(typeOf(p) === 'Int' ? /^-?\d+$/ : /^\d+$/).test(value)) throw Error(p.name + ' needs an integer.');
    if (!['U128', 'U256'].includes(typeOf(p)) && Number.isSafeInteger(Number(value))) return Number(value);
  }
  return value;
}
function funds(text: string): Coin[] {
  if (!text.trim()) return [];
  return text.split(',').map((part) => {
    const match = /^(\d+)\s*([a-zA-Z][\w./:-]*)$/.exec(part.trim());
    if (!match) throw Error('Funds use an amount and denomination, for example 37 uatom.');
    return { amount: match[1], denom: match[2] };
  });
}

export type Panel = { kind: Call['kind']; address: string; sender: string; handler: string };
export function panel(
  s: Snapshot,
  form: Panel,
  mode: Mode,
  desc?: Description,
  example?: Example,
  problem?: string
) {
  const deploying = form.kind === 'instantiate',
    query = form.kind === 'query';
  const instance = s.contracts.find((c) => c.address === form.address);
  const code = s.codes.find((c) => c.codeId === instance?.codeId);
  const description = deploying ? desc : code?.description;
  const handlers = description?.handlers.filter((h) => h.kind === form.kind) ?? [];
  if (!handlers.some((h) => h.name === form.handler)) form.handler = handlers[0]?.name ?? '';
  const handler = handlers.find((h) => h.name === form.handler);
  const requiresInterpreter = deploying && !example && mode === 'wasm';
  const disabled = (!query && s.cursor < s.end) || requiresInterpreter;
  const available = s.codes.every((c) => c.example) && (!deploying || example);
  const label = deploying ? 'Deploy ' + (desc?.name ?? '') : (query ? 'Query #' : 'Send #') + form.handler;
  const accounts = ['alice', 'bob', 'admin'];
  const selected = s.accounts.find((a) => a.address === form.sender);
  const sender = `<div class="st-pair">
    <label>Sender<select id="sender">${accounts.map((a) => option(a, a, form.sender === a)).join('')}</select></label>
    <label>Funds<input id="funds" name="funds" placeholder="0 uatom" value="${esc(Object.hasOwn(defaultFunds, form.handler) ? defaultFunds[form.handler] : '')}"></label>
    </div>`;
  $('#panel').innerHTML = `
    <div class="st-bar"><b>${tools.chain}</b><span>${modes[mode]}</span></div>
    <div class="st-tabs">${press('exec', 'Execute', form.kind === 'exec')}${press('query', 'Query', query)}${press('instantiate', 'Deploy', deploying)}</div>
    <form id="call">
    ${
      deploying
        ? `<div class="st-code-name">${esc(desc?.name ?? 'Current file')}<small>${example ? 'Release available' : 'Interpreter only'}</small></div>`
        : `<label>Contract<select id="target">${s.contracts.map((c) => option(c.address, c.name + ' · ' + c.address, c.address === form.address)).join('')}</select></label>`
    }
    ${
      handler
        ? `
      ${deploying ? '' : `<label>Handler<select id="method">${handlers.map((h) => option(h.name, '#' + h.name + '()', h.name === form.handler)).join('')}</select></label>`}
      ${fields(handler.params)}
      ${handler.params.some((p) => p.name.endsWith('_code_id')) && deploying ? '<p>“auto” stores the matching TerraSwap code on this chain.</p>' : ''}
      ${query ? '<p>A query reads the selected block without adding a transaction.</p>' : sender}
      ${
        requiresInterpreter
          ? '<p>Edited code runs in the interpreter.</p><button type="button" class="st-go" data-act="new-interpreter">Start interpreter chain</button>'
          : `<button class="st-go" ${disabled ? 'disabled' : ''} type="submit"><svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true"><path d="M0 0L12 7L0 14Z" fill="currentColor"/></svg>${esc(label)}</button>`
      }
      ${available ? '<button type="button" data-act="compare" ' + (disabled ? 'disabled' : '') + '>Compare both engines</button>' : ''}
      <div id="form-error" class="st-error" role="alert"></div>
    `
        : `<p>${esc(deploying ? problem || (desc ? 'This contract has no initializer.' : 'Checking the source…') : instance ? 'No matching handlers.' : 'The chain has no contracts yet.')}</p>`
    }
    </form>
    <div class="st-wallet"><div class="st-bar">Accounts<select id="denom" aria-label="Balance denomination">
      ${['uatom', 'uaaa', 'ubbb'].map((d) => option(d, d, d === 'uatom')).join('')}</select></div>
    ${accounts.map((addr) => `<div class="st-row ${selected?.address === addr && !query ? 'chosen' : ''}">${addressLink(addr)}<span></span></div>`).join('')}</div>`;
  const denom = $<HTMLSelectElement>('#denom');
  denom.value =
    Object.hasOwn(defaultFunds, form.handler) && defaultFunds[form.handler].includes('uaaa')
      ? 'uaaa'
      : 'uatom';
  balances(s);
  $('#mobile-call').innerHTML =
    handler && !disabled && !handler.params.length
      ? `<button class="st-go" form="call" type="submit">${esc(label)}</button><a href="#panel">Configure ↓</a>`
      : `<a href="#panel">Message form ↓</a>`;
  return (source: string): Call => {
    if (!handler || disabled) throw Error('No handler is available.');
    const data = new FormData($<HTMLFormElement>('#call'));
    const args = Object.create(null);
    for (const param of handler.params) {
      const value = String(data.get('arg-' + param.name) ?? '');
      if (param.optional && !value) continue;
      args[param.name] = parse(param, value);
    }
    return {
      kind: form.kind,
      sender: query ? '' : form.sender,
      address: form.address,
      msg: deploying ? args : { [snake(handler.name)]: args },
      funds: funds(String(data.get('funds') ?? '')),
      source,
    };
  };
}

export function balances(s: Snapshot) {
  const denom = $<HTMLSelectElement>('#denom').value;
  for (const row of document.querySelectorAll('.st-wallet .st-row')) {
    const address = row.querySelector('a')?.textContent;
    const balance = s.accounts.find((a) => a.address === address)?.balances.find((b) => b.denom === denom);
    row.querySelector('span')!.textContent = BigInt(balance?.amount ?? '0').toLocaleString('en-US');
  }
}
