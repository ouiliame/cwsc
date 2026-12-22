import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { Chain, inspect, type Coin, type Result } from '../../../engine';

export const replHelp = `cwsc repl [file.cws]

The local interpreter loads Counter by default. A session starts as alice.
A bare expression runs in an isolated query. Contract commands use the session.

  2 + 3 * 4                     Evaluate a CWScript expression
  let factor = 3               Bind a value for subsequent expressions
  clear                        Forget expression bindings
  load <file.cws>               Select self-contained contract code
  handlers                      Show the selected code's interface
  init {"count":7}              Instantiate and select the new address
  exec increment                Send {"increment":{}}
  exec reset {"count":3}        Send a message with arguments
  query {"count":{}}            Read a result (query count also works)
  sender <address>              Change the calling account
  account [{"denom":"u","amount":"20"}]  Set the sender's balances
  funds [{"denom":"u","amount":"5"}]     Attach coins to the next init or exec
  use <address>                 Select a previous instance
  block [seconds]               Advance one block
  state                         Read stored fields
  trace                         Show steps from the last call
  help                          Print this list
  quit                          End the session

Commands also accept a leading colon. Pipes read one command per line.`;

function message(args: string) {
  if (!args) throw Error('Expected a handler name or JSON message');
  if (args.startsWith('{')) return JSON.parse(args);
  const [name, ...rest] = args.split(/\s+/);
  const payload = args.slice(name.length).trimStart();
  return { [name.replace(/^#/, '')]: rest.length ? JSON.parse(payload) : {} };
}
function expression(bindings: string[], text: string) {
  // The engine evaluates CWScript, including prior let statements. Keep
  // this scratch query independent of the contract session and its state.
  const chain = new Chain();
  const code = chain.storeCode(
    'contract Expression { #instantiate() {} query #value() {\n' +
      bindings.join('\n') +
      '\nreturn ' +
      text.replace(/;$/, '') +
      '; } }'
  );
  const init = chain.instantiate('alice', code, {});
  const result = chain.query(init.address, { value: {} });
  if (!result.ok) throw Error(result.error);
  return result.data;
}

export class Session {
  private chain = new Chain();
  private sender = 'alice';
  private address = '';
  private code = 0;
  private source = '';
  private funds: Coin[] = [];
  private trace: Result['trace'] = [];
  private bindings: string[] = [];

  constructor(source: string) {
    this.load(source);
  }
  private load(source: string) {
    this.code = this.chain.storeCode(source);
    this.source = source;
    this.address = '';
    return inspect(source).name;
  }
  private selected() {
    if (!this.address)
      throw Error('No instance selected. Use init {} or use <address>.');
    return this.address;
  }
  private result(tx: Result, action: string) {
    this.trace = tx.trace;
    if (!tx.ok) throw Error(tx.error);
    if (action === 'init') this.address = tx.address;
    if (action === 'query') return tx.data;
    return { address: tx.address, events: tx.events, data: tx.data };
  }
  run(line: string): unknown {
    const [word] = line.split(/\s+/);
    const cmd = word.replace(/^:/, '');
    const arg = line.slice(word.length).trim();
    switch (cmd) {
      case 'clear':
        this.bindings = [];
        return null;
      case 'let': {
        const name = arg.match(/^([a-zA-Z_]\w*)\s*(?:=|:)/)?.[1];
        if (!name) throw Error('Expected let name = expression');
        const next = [...this.bindings, 'let ' + arg.replace(/;$/, '') + ';'];
        const value = expression(next, name);
        this.bindings = next;
        return value;
      }
      case 'eval':
        return expression(this.bindings, arg);
      case 'help':
        return replHelp;
      case 'handlers':
        return inspect(this.source).handlers.map(({ kind, name, params }) => ({
          kind,
          name,
          params,
        }));
      case 'load':
        return this.load(readFileSync(arg, 'utf8'));
      case 'sender':
        if (arg) this.sender = arg;
        return this.sender;
      case 'account':
        this.chain.account(this.sender, JSON.parse(arg));
        return this.chain.accounts;
      case 'funds': {
        const coins = JSON.parse(arg);
        if (!Array.isArray(coins)) throw Error('Expected an array of coins');
        this.funds = coins;
        return coins;
      }
      case 'init':
      case 'exec': {
        const msg = cmd === 'init' ? JSON.parse(arg || '{}') : message(arg);
        const funds = this.funds;
        this.funds = [];
        const tx =
          cmd === 'init'
            ? this.chain.instantiate(this.sender, this.code, msg, {
                funds,
                admin: this.sender,
              })
            : this.chain.execute(this.sender, this.selected(), msg, funds);
        return this.result(tx, cmd);
      }
      case 'query':
        return this.result(this.chain.query(this.selected(), message(arg)), cmd);
      case 'state':
        return this.chain.state(this.selected());
      case 'trace':
        return this.trace;
      case 'use': {
        const source = this.chain.source(arg);
        this.code = this.chain.contracts.find((c) => c.address === arg)!.codeId;
        this.source = source;
        this.address = arg;
        return arg;
      }
      case 'block':
        return this.chain.advanceBlock(arg ? Number(arg) : 5);
      default:
        if (line.startsWith(':'))
          throw Error('Unknown command ' + word + '. Type help for commands.');
        return expression(this.bindings, line);
    }
  }
}

export async function repl(source: string) {
  const session = new Session(source);
  const terminal = !!process.stdin.isTTY && !!process.stdout.isTTY;
  const reader = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal,
    prompt: 'cws> ',
  });
  if (terminal) {
    console.log(
      'CWScript · cosmwasm-std 1.5 · local interpreter\n' +
        inspect(source).name +
        ' loaded. Type help for commands.'
    );
    reader.prompt();
  }
  let failed = false;
  try {
    for await (const raw of reader) {
      const line = raw.trim();
      if (/^:?(quit|exit)$/.test(line)) break;
      if (line && !line.startsWith('//')) {
        try {
          const result = session.run(line);
          console.log(
            result === replHelp
              ? result
              : JSON.stringify(result, null, terminal ? 2 : 0)
          );
        } catch (error) {
          failed = true;
          console.error(
            'cwsc repl: ' + (error instanceof Error ? error.message : error)
          );
        }
      }
      if (terminal) reader.prompt();
    }
  } finally {
    reader.close();
  }
  return !terminal && failed ? 1 : 0;
}
