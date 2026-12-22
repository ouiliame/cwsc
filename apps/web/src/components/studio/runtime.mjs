import * as interpreter from '@cwscript/engine';
import { CWScriptParser } from '../../../../../packages/compiler/src/parser/CWScriptParser.ts';
import common from '../../../../../contracts/examples/terraswap/src/common.cws' with { type: 'text' };

// Both browser front ends take one source. Keep the original line numbers for
// statements and append the shared declarations after the contract.
function linked(source) {
  const local = /^import\s*\{[^}]+\}\s*from\s*["']\.\/common\.cws["'];?[ \t]*/m;
  return local.test(source)
    ? source.replace(local, (match) => match.replace(/[^\n]/g, ' ')) + '\n' + common
    : source;
}
const directory = new URL('./', self.location.href);
// Install the message handler synchronously. A module worker can receive
// the first request while the release module is still loading.
let release, examples;
const ready = import(new URL('cwsimulate.js', directory).href).then((module) => {
  release = module;
  examples = release.examples.map((e) => ({ ...e, description: release.inspect(e.source) }));
});
const example = (id) => examples.find((e) => e.id === id);
const match = (text) => examples.find((e) => e.source === text || linked(e.source) === text);
const loaded = new Set();

function analyse(source) {
  const text = linked(source);
  const result = { text, tree: [] };
  try {
    const ast = CWScriptParser.parse(source).ast;
    const visible = (node) => /(Defn|Stmt|Expr)$/.test(node.$kind) || node.$kind === 'Param';
    for (const node of ast.walkDescendants()) {
      if (!visible(node)) continue;
      const { start, stop } = node.nearestNodeCtx;
      result.tree.push({
        kind: node.$kind,
        name: node.name?.value || node.ident?.value || '',
        depth: node.ancestors.filter(visible).length,
        line: start.line,
        end: stop?.line ?? start.line,
      });
    }
    result.description = interpreter.inspect(text);
  } catch (e) {
    result.error = e.message;
    result.line = e.span?.line;
  }
  return result;
}

async function prepare(source, wasm) {
  if (!wasm) return linked(source);
  const e = match(source);
  if (!e) throw Error('Release Wasm needs an unedited example for every code on the chain.');
  if (!loaded.has(e.id)) {
    await release.loadExample(e.id, directory);
    loaded.add(e.id);
  }
  return e.source;
}

function fresh(backend, chainId) {
  const c = new backend.Chain({ chainId });
  for (const address of ['alice', 'bob', 'admin']) {
    c.account(
      address,
      ['uatom', 'uaaa', 'ubbb'].map((denom) => ({ denom, amount: '1000000' }))
    );
  }
  return c;
}

// Keep the active chain warm. Reuse only an exact log (including cursor)
// on the same backend. Detach it before writes so a thrown error cannot
// leave a mutated chain under the old log key.
let active;
async function run({ type, draft, call, position, branch, starter, mode = draft.mode }) {
  const wasm = mode === 'wasm';
  const backend = wasm ? release : interpreter;
  let chain;
  if (type !== 'compare' && !branch && active?.mode === mode && active.log === draft.log) {
    chain = active.chain;
    active = undefined;
  } else if (!draft.log) {
    chain = fresh(backend, draft.name);
  } else {
    // Convert code only on the replay copy. The original digest and future
    // transactions must survive a comparison or a fork from the past.
    const log = JSON.parse(draft.log);
    if (branch) log.actions.length = log.cursor;
    for (const a of log.actions) {
      if (a.kind === 'storeCode') a.source = await prepare(a.source, wasm);
    }
    chain = backend.Chain.importJSON(JSON.stringify(log));
  }
  const store = async (source) => {
    const ready = await prepare(source, wasm);
    return chain.codes.find((c) => c.source === ready)?.codeId ?? chain.storeCode(ready);
  };
  if (starter) {
    const address = chain.instantiate(
      'alice',
      await store(example('counter').source),
      { count: 0 },
      { admin: 'admin' }
    ).address;
    for (const sender of ['bob', 'alice']) {
      chain.advanceBlock();
      chain.execute(sender, address, { increment: {} });
    }
  }
  if (position !== undefined) chain.restore(position);
  let query;
  if (call) {
    const { kind, sender, msg, funds, source, address } = call;
    if (kind === 'query') query = chain.query(address, msg);
    else {
      if (chain.snapshot() !== JSON.parse(chain.exportJSON()).actions.length)
        throw Error('Branch here or return to the latest block before sending.');
      if (!['alice', 'bob', 'admin'].includes(sender)) throw Error('Choose a test account.');
      if (chain.transactions.length) chain.advanceBlock();
      if (kind === 'instantiate') {
        // Code IDs depend on the chain's existing uploads. The generated
        // form can use "auto" for the pair and liquidity token dependencies.
        for (const [field, id] of [
          ['token_code_id', 'terraswap-token'],
          ['pair_code_id', 'terraswap-pair'],
        ]) {
          if (msg[field] === 'auto') msg[field] = await store(example(id).source);
        }
        chain.instantiate(sender, await store(source), msg, { admin: 'admin', funds });
      } else chain.execute(sender, address, msg, funds);
    }
  }
  const log = chain.exportJSON();
  const cursor = chain.snapshot(),
    end = JSON.parse(log).actions.length;
  chain.restore(end);
  const transactions = chain.transactions;
  chain.restore(cursor);
  const { contracts, accounts, block } = chain;
  const codes = chain.codes.map((code) => {
    const e = match(code.source);
    return {
      ...code,
      original: e?.source ?? code.source,
      example: e?.id,
      description: e?.description ?? backend.inspect(code.source),
    };
  });
  const pin = draft.pin;
  const pinned = pin && chain.query(pin.address, pin.msg);
  if (type !== 'compare') active = { mode, log, chain };
  return { accounts, contracts, codes, block, transactions, log, cursor, end, query, pinned };
}

self.onmessage = async ({ data }) => {
  try {
    await ready;
    let result;
    if (data.type === 'analyse') result = analyse(data.source);
    else if (data.type === 'catalog') result = examples;
    else if (data.type === 'compare') {
      result = [];
      for (const mode of ['interpreter', 'wasm']) {
        const s = await run({ ...structuredClone(data), mode });
        const receipt = s.query ?? s.transactions.at(-1);
        result.push({
          ok: receipt.ok,
          error: receipt.error,
          data: receipt.data,
          storage: Object.fromEntries(s.contracts.map((c) => [c.address, c.state])),
          balances: Object.fromEntries(s.accounts.map((a) => [a.address, a.balances])),
        });
      }
    } else result = await run(data);
    self.postMessage({ id: data.id, result });
  } catch (error) {
    self.postMessage({ id: data.id, error: error.message });
  }
};
