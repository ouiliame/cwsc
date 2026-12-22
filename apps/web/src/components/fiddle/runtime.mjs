import { Chain, inspect } from '../../generated/engine.mjs';

// The static page and the worker use the same interpreter, setup and trace format.
// A fresh instance belongs to one editor. Replies run only through a submessage.
function checked(result) {
  if (!result.ok) throw Error(result.error);
  return result;
}

function describe(source, defaults) {
  return inspect(source).handlers.filter(h => h.kind !== 'reply').map(({kind, name, params}) => {
    const id = kind + '/' + name;
    const args = Object.fromEntries(params.filter(p => !p.optional).map(p => [
      p.name, /^U(128|256)|^Dec/.test(p.type) ? '1' : /^U|^Int/.test(p.type) ? 1 :
        p.type === 'Bool' ? true : p.type === 'Binary' ? 'e30=' : 'alice',
    ]));
    return { id, name, kind, args: defaults[id] ?? args, label: (kind === 'migrate' ? '' : '#') + name };
  });
}

function trace(result) {
  const display = value => JSON.stringify(value) ?? '∅';
  return result.trace.flatMap(step => {
    const changes = step.diff.map(d => d.path.join('.') + ' ' + display(d.before) + ' → ' + display(d.after));
    const entries = [
      ...changes, ...step.events.map(e => e.type + ' ' + e.attributes.map(a => a.key + '=' + a.value).join(' ')),
      ...step.messages.map(m => m.kind + ' ' + m.target),
    ];
    if (!entries.length) entries.push(step.kind.replace(/(Defn|Stmt|Expr)$/, ''));
    return entries.map(entry => 'L' + step.span.line + '  ' + step.handler + '  ' + entry);
  }).join('\n') || result.error || result.kind;
}

export function session(source, config) {
  const handlers = describe(source, config.args);
  const chain = new Chain();
  for (const account of ['alice','bob','admin']) {
    chain.account(account, ['uatom','uosmo','uaaa','ubbb'].map(denom => ({
      denom, amount: denom === 'uatom' ? '100' : denom === 'uosmo' ? '50' : '1000000',
    })));
  }
  for (const dep of config.dependencies ?? []) {
    const code = chain.storeCode(dep.source);
    if (dep.init) checked(chain.instantiate('alice', code, dep.init));
  }
  const code = chain.storeCode(source);
  let address;
  const run = (id, sender, args, funds) => {
    const h = handlers.find(x => x.id === id);
    if (!h) throw Error('No such handler. Check the contract and try again.');
    const msg = { [h.name]: args };
    let tx;
    if (h.kind === 'instantiate') {
      tx = chain.instantiate(sender, code, args, { admin: sender, funds });
      if (tx.ok) address = tx.address;
    } else if (!address) throw Error('Create an instance with #instantiate first.');
    else if (h.kind === 'exec') tx = chain.execute(sender, address, msg, funds);
    else if (h.kind === 'migrate') tx = chain.migrate(sender, address, code, args);
    else tx = chain.query(address, msg);
    const state = address ? chain.state(address) : {};
    const summary = tx.ok ? tx.data != null ? JSON.stringify(tx.data) :
      (h.kind === 'instantiate' ? 'Created ' + address : 'Success') : tx.error;
    return { handlers, state: JSON.stringify(state, null, JSON.stringify(state).length < 28 ? 0 : 2), trace: trace(tx), ok: tx.ok,
      result: h.label + '  ' + summary };
  };
  const init = handlers.find(h => h.kind === 'instantiate');
  if (!init) throw Error('Add #instantiate to create a local instance.');
  let initial = run(init.id, config.creator, init.args, config.funds[init.id] ?? []);
  if (initial.ok) {
    for (const step of config.setup ?? []) {
      initial = run('exec/' + step.name, step.sender, step.args ?? {}, step.funds ?? []);
      if (!initial.ok) break;
    }
  }
  return { initial, run };
}
