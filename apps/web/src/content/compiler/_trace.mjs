// Run with Bun from the repo root. --write refreshes the checked-in evidence.
// Keep the cited lines and their positions in sync with the generated crate.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { CharStreams } from 'antlr4ts';
import { CWScriptLexer } from '../../../../../packages/compiler/src/grammar/CWScriptLexer';
import { CWScriptParser } from '../../../../../packages/compiler/src/grammar/CWScriptParser';
import { compileFile, parse } from '../../../../../packages/compiler/src/compiler';
import { compose } from '../../../../../packages/compiler/src/semantics/composition';
import { indexContractNodes, contractAstToCg } from '../../../../../packages/compiler/src/e2e-helpers/contract-to-cg';
import { formatRust } from '../../../../../packages/compiler/src/rust/format';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const input = name => read('../../../samples/story/' + name + '.cws');
const source = input('Counter');
assert.equal(source, read('../../../../../contracts/examples/counter/src/Counter.cws'));
const parsed = parse(source, 'Counter.cws');
const { contract, namespaces, checkedQueries } = compose(parsed, new Map(), error => assert.fail(error));
const nodes = indexContractNodes(contract);
const reset = nodes.execDefns.find(d => d.name.value === '#reset');
const model = contractAstToCg(contract, { namespaces, checkedQueries });
const raw = model.build().getFile('src/lib.rs');
const result = compileFile(parsed);
assert.deepEqual(result.diagnostics, []);
assert.equal(formatRust(raw), result.files['src/lib.rs']);
const tokens = text => new CWScriptLexer(CharStreams.fromString(text)).getAllTokens()
  .filter(t => t.channel === 0).map(t => [t.line, t.charPositionInLine, CWScriptLexer.VOCABULARY.getSymbolicName(t.type), t.text]);
const tree = reset.$antlrParseRuleCtx;
const fields = parsed.astToJson(reset).$fields;
const param = fields.params.$list[0].$fields;
const trace = {
  tokens: tokens(source).filter(([line]) => line === tree.start.line),
  params: tree.parenParamList().toStringTree(CWScriptParser.ruleNames),
  name: fields.name,
  parameter: {
    name: param.name.$fields.value, optional: param.optional,
    ty: param.ty.$kind, inner: param.ty.$fields.ty.$fields.ident.$fields.value,
  },
  statements: fields.body.$fields.stmts.$list.map(s => s.$kind),
  diagnostics: result.diagnostics,
  contract: contract.name.value,
  index: Object.fromEntries(['stateDefns', 'errorDefns', 'execDefns', 'queryDefns']
    .map(k => [k, nodes[k].map(n => n.name.value)])),
  variant: model.msgMod.execMsg.variants.find(v => v.fnName === 'reset'),
  storage: model.stateMod.stateFields,
  body: model.implMod.execImplFns.find(fn => fn.fnName === 'reset').body.join('\n'),
  raw: raw.slice(raw.indexOf('pub fn exec_reset_impl'), raw.indexOf('pub fn query_count_impl')).trimEnd(),
  files: Object.keys(result.files).sort(),
  config: result.files['.cargo/config.toml'].trimEnd(),
  remainder: ['a%b', 'a % b'].map(text => tokens(text).map(t => t.slice(2))),
};

// Each diagnostic comes from one deliberate edit to an otherwise valid file.
function rejected(name, from, to) {
  const text = input(name).replace(from, to);
  assert.notEqual(text, input(name));
  const { files, diagnostics } = compileFile(parse(text, name + '.cws'));
  assert.deepEqual(files, {});
  const issue = diagnostics.find(d => d.severity === 'error');
  assert.ok(issue);
  return { ...issue, file: name + '.cws', source: text.split('\n')[issue.line - 1] };
}
const errors = {
  hash: rejected('Counter', 'exec #reset', 'exec reset'),
  sender: rejected('Counter', 'return $state.owner;', 'return $info.sender;'),
  signature: rejected('Stride', 'exec #advance()\n', 'exec #advance(by: U32)\n'),
};

// Mark boundaries by source text. A missing boundary must fail the check.
function section(text, first, last = first) {
  const lines = text.split('\n');
  const start = lines.findIndex(s => s.trimStart().startsWith(first));
  const pad = lines[start]?.match(/^ */)[0] ?? '';
  const through = last.startsWith('through:');
  const boundary = through ? last.slice('through:'.length) : last;
  const match = lines.findIndex((s, i) => i >= start && s.trimStart().startsWith(boundary));
  const end = through || last === '}'
    ? lines.findIndex((s, i) => i >= match && s === pad + '}')
    : match;
  assert.ok(match >= 0, 'Missing boundary ' + boundary);
  assert.ok(start >= 0 && end >= start, 'Missing excerpt ' + first + ' ... ' + last);
  const block = lines.slice(start, end + 1);
  const indent = Math.min(...block.filter(Boolean).map(l => l.match(/^ */)[0].length));
  return { line: start + 1, code: block.map(l => l.slice(indent)).join('\n') };
}
const crates = new Map();
const pairs = {};
function cite(name, selections) {
  const cws = input(name);
  const built = compileFile(parse(cws, name + '.cws'));
  const { files, diagnostics } = built;
  assert.deepEqual(diagnostics, []);
  assert.ok(built.name && !crates.has(built.name));
  crates.set(built.name, files);
  for (const [id, [a, b, ...rust]] of Object.entries(selections)) {
    const { line, code } = section(cws, a, b);
    pairs[id] = { name, line, count: code.split('\n').length,
      rust: rust.map(bounds => section(files['src/lib.rs'], ...bounds)) };
  }
}
cite('Counter', {
  reset: ['exec #reset', '}', ['pub enum ExecuteMsg', '}'], ['ExecuteMsg::Reset'], ['pub fn exec_reset_impl', '}']],
  context: ['#instantiate', '}', ['pub struct ExecuteCtx', "pub type InstantiateCtx"], ['pub struct QueryCtx', '}']],
  state: ['state {', '}', ['pub const COUNT', 'pub const OWNER']],
  decrement: ['exec #decrement', '}', ['if COUNT.load', '})?;']],
  count: ['query #count', '}', ['pub fn query_count_impl', '}']],
  default: ['#instantiate', '}', ['pub struct InstantiateMsg', '}'], ['COUNT.save', ')?;']],
});
cite('Gauge', {
  numbers: ['exec #record', '}', ['pub enum ExecuteMsg', '}']],
  interpolation: ['if units', '}', ['if units', '}']],
  measured: ['emit Measured', 'emit Measured', ['_response = _response.add_event', ');']],
});
cite('Directory', {
  map: ['query #exact', 'through:query #enabled', ['pub fn query_exact_impl', 'through:pub fn query_enabled_impl']],
});
cite('Reading', {
  record: ['let p =', 'let same', ['let mut p =', 'let mut same']],
  variant: ['enum Fix', '}', ['pub enum Fix', '}'], ['LATEST.save(ctx.deps.storage, &(Fix::Located']],
  generic: ['fn identity', '}', ['pub fn identity', '}']],
});
cite('Recovery', {
  check: ['fn check!', '}', ['pub fn check(', '}']],
  strict: ['exec #strict', '}', ['let mut n = check', 'MARK.save']],
  statement: ['exec #statement', '}', ['match check(', '}']],
  expression: ['exec #expression', '}', ['let mut n = match', 'MARK.save']],
});
cite('Relay', {
  relay: ['exec #inspect', '}', ['let mut info = ctx', '}));']],
  guard: ['exec #record', '}', ['if ctx.info.sender', '_response = _response.add_attribute']],
});
cite('Factory', {
  creation: ['@reply.success', ');', ['_response = _response.add_submessage', '});']],
  ready: ['reply.success', '}', ['1u64 =>'], ['pub fn reply_success_ready_impl', '}']],
});
cite('Stride', {
  declarations: ['interface Readable', 'through:interface Adjustable', ['pub enum ExecuteMsg', '}'], ['pub enum QueryMsg', '}']],
  child: ['export contract Stride', '}', ['COUNT.save'], ['pub fn step()', '}']],
  inherited: ['exec #advance() {', '}', ['COUNT.update', '})?;']],
  countType: ['query #count() -> U32 {', '}', ['pub fn query_count_impl', '}']],
});
const manifest = section(result.files['Cargo.toml'], '[dependencies.cosmwasm-std]', 'version =');
// The initializer also calls BALANCES.update, but adds 100. Restrict the
// excerpt to #touch so both the key and subtraction match the balance tree.
const state = read('../../../../../contracts/examples/lang-features/src/StateBlocks.cws');
const balances = compileFile(parse(state, 'StateBlocks.cws'));
assert.deepEqual(balances.diagnostics, []);
const touch = section(balances.files['src/lib.rs'], 'pub fn exec_touch_impl', '}');
const update = section(touch.code, 'BALANCES.update(', ')?;');
update.line += touch.line - 1;
assert.match(update.code, /c -= Uint128::new\(1u128\)/);
const evidence = { trace, errors, manifest, pairs, update };
const file = new URL('_evidence.json', import.meta.url);
if (process.argv.includes('--write')) writeFileSync(file, JSON.stringify(evidence, null, 2) + '\n');
else assert.deepEqual(evidence, JSON.parse(readFileSync(file, 'utf8')));
console.log('Verified Counter trace,', Object.keys(pairs).length, 'comparisons and', Object.keys(errors).length, 'diagnostics');

// Exercise the exact same translations. Keep Cargo files out of the site tree.
if (process.argv.includes('--test')) {
  const cache = resolve('.cache');
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, 'story-'));
  try {
    const dependencies = [];
    for (const [name, files] of crates) {
      for (const [file, code] of Object.entries(files)) {
        const path = join(dir, name, file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, code);
      }
      dependencies.push(`${name} = { path = "${name}", features = ["library"] }`);
    }
    writeFileSync(join(dir, 'Cargo.toml'), `[package]
name = "story-checks"
version = "0.1.0"
edition = "2021"
publish = false

[[test]]
name = "behavior"
path = "behavior.rs"

[dev-dependencies]
cosmwasm-std = "~1.5"
cw-multi-test = "0.20.1"
serde_json = "1"
${dependencies.join('\n')}
`);
    for (const file of ['behavior.rs', 'gauge-error.txt']) {
      writeFileSync(join(dir, file), read('../../../samples/story/' + file));
    }
    execFileSync('cargo', ['test', '--manifest-path', join(dir, 'Cargo.toml'), '--test', 'behavior'], {
      stdio: 'inherit',
      env: { ...process.env, CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR || join(cache, 'target') },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
