// node apps/web/samples/reference/verify.mjs [--update]
// This checks the *displayed* output in addition to check-samples.mjs's Cargo checks.
// The site embeds the reviewed excerpts and their line numbers in each reference page.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ref = dirname(fileURLToPath(import.meta.url));
const cli = resolve(ref, '../../../../packages/compiler/src/cli.ts');
const snapshot = join(ref, 'excerpts.json');
const read = path => readFileSync(path, 'utf8');
const scratch = mkdtempSync(join(tmpdir(), 'cwsc-reference-'));
const output = {};
const crates = new Map();

function compile(args, status) {
  const result = spawnSync('bun', [cli, ...args], { cwd: scratch, encoding: 'utf8' });
  if (result.error) throw result.error;
  assert.equal(result.status, status, result.stderr);
  if (status === 0) assert.equal(result.stderr, '');
  return (status ? result.stderr : result.stdout).trimEnd();
}

// Ends at a line with the same indentation as the first line, unless given
// an explicit end marker. Anchor on generated text, never hand-count lines.
function excerpt(key, start, end = '', before = 0) {
  const crate = key.split('.')[0];
  const lines = crates.get(crate);
  const index = lines.findIndex(line => line.trimStart().startsWith(start));
  assert(index >= before, key + ': missing ' + start);
  const first = index - before;
  const pad = lines[first].match(/^ */)[0];
  const last = !end ? index : lines.findIndex((line, i) =>
    i > index && (end === '}' ? line === pad + '}' : line.trimStart().startsWith(end)));
  assert(last >= index, key + ': missing end ' + end);
  const code = lines.slice(first, last + 1).map(line => {
    assert(line.startsWith(pad) || !line.trim(), key + ': inconsistent indentation');
    return line.slice(pad.length);
  }).join('\n');
  output[key] = { line: first + 1, code };
}

// Negative tests mutate a copy. The source offered in the playground always builds.
function diagnostic(key, file, from, to) {
  const source = read(join(scratch, 'src', file));
  const changed = source.replace(from, to);
  assert.notEqual(source, changed);
  writeFileSync(join(scratch, file), changed);
  const code = compile(['check', file], 1);
  assert(code.startsWith(file + ':') && code.includes('error: '), code);
  output[key] = { code };
}

function checkPages() {
  const sources = new Set();
  const excerpts = new Set();
  const content = resolve(ref, '../../src/content');
  for (const section of ['language', 'status']) {
    for (const file of readdirSync(join(content, section)).filter(f => f.endsWith('.mdx'))) {
      const mdx = read(join(content, section, file));
      // This site's MDX parser renders pipe tables as paragraphs.
      assert(!/^\|\s*:?-{3}/m.test(mdx), file + ': use ApiTable');
      assert(mdx.includes('<Sample name="') && mdx.includes('<Sample rust="'),
        file + ': missing checked source or Rust output');
      for (const [, name] of mdx.matchAll(/<Sample name="([^"]+)"/g)) sources.add(name + '.cws');
      for (const [, key] of mdx.matchAll(/<Sample (?:rust|error)="([^"]+)"/g)) excerpts.add(key);
    }
  }
  assert.deepEqual(sources, new Set(readdirSync(join(ref, 'src')).filter(f => f.endsWith('.cws'))));
  assert.deepEqual(excerpts, new Set(Object.keys(output)));
}

try {
  cpSync(join(ref, 'src'), join(scratch, 'src'), { recursive: true });
  cpSync(join(ref, 'cwsproject.json'), join(scratch, 'cwsproject.json'));
  for (const path of compile(['build'], 0).split(/\r?\n/)) {
    const crate = dirname(path);
    const rust = read(join(scratch, crate, 'src/lib.rs'));
    assert(!/todo!\(|\/\* TODO/.test(rust), crate);
    crates.set(crate.split(/[\\/]/).at(-1), rust.split('\n'));
  }
  excerpt('tally', 'pub enum ExecuteMsg', '}', 3);
  excerpt('tally.dispatch', 'match msg {', '}');
  excerpt('tally.read', 'pub fn query_count_impl', '}');
  excerpt('meter', 'pub const READINGS');
  excerpt('meter.update', 'READINGS.update', '})?;');
  excerpt('visits', 'pub const VISITS');
  excerpt('visits.update', 'VISITS.update', ')?;');
  excerpt('visits.read', 'pub fn query_visits_impl', '}');
  excerpt('visits.seen', 'pub fn query_seen_impl', '}');
  excerpt('visits.remove', 'VISITS.remove');
  excerpt('clock', 'pub struct InstantiateMsg', '}', 1);
  excerpt('clock.save', 'OWNER.save', ')?;');
  excerpt('notebook', 'pub enum ExecuteMsg', '}', 1);
  excerpt('notebook.dispatch', 'match msg {', '}');
  excerpt('position', 'pub enum ExecuteMsg', '}');
  excerpt('reading', 'pub fn query_above_impl', '}');
  excerpt('revision', 'pub fn migrate(', '}');
  excerpt('receipt', 'pub struct ExecuteCtx', '}');
  excerpt('receipt.query', 'pub struct QueryCtx', '}');
  excerpt('names', 'let mut group_size', 'return Ok');
  excerpt('inventory', 'pub struct Batch', '}', 1);
  excerpt('inventory.alias', 'pub type Quantity');
  excerpt('ratio', 'pub fn query_share_impl', '}');
  excerpt('ratio.whole', 'pub fn query_whole_impl', '}');
  excerpt('bins', 'pub const TAGS:', 'pub const COUNTS');
  excerpt('addresses', 'pub fn instantiate_impl(', '}');
  excerpt('limit', 'EXPLICIT.save', 'LIMIT.save');
  excerpt('defaults', 'let mut result', '.unwrap_or');
  excerpt('coordinates', 'pub struct Point', '}', 1);
  excerpt('coordinates.save', 'ORIGIN.save', ')?;');
  excerpt('access', 'pub enum Gate', '}', 1);
  excerpt('access.test', 'let mut gate', 'return Ok');
  excerpt('records', 'pub struct Entry', '', 1);
  excerpt('markers', 'pub struct Ready', '', 1);
  excerpt('pairs', 'pub struct Pair', '}', 1);
  excerpt('pairs.fn', 'pub fn identity', '}');
  excerpt('quota', 'pub fn positive', '}');
  excerpt('quota.call', 'LIMIT.save');
  excerpt('steps', 'pub fn bump', '}');
  excerpt('steps.read', 'pub fn current', '}');
  excerpt('vectors', 'impl std::ops::Add', '}');
  excerpt('vectors.method', 'impl Offset', '}');
  excerpt('capacity', 'pub const MAX_SLOTS', 'pub const EDITION');
  excerpt('score', 'let mut score', 'return Ok');
  excerpt('labels', 'PATTERN.save');
  excerpt('labels.format', 'return Ok(to_json_binary');
  excerpt('bounds', 'let mut min', 'return Ok');
  excerpt('votes', 'let mut count', 'return Ok');
  excerpt('scale', 'let mut items', 'return Ok');
  excerpt('threshold', 'pub enum ContractError', '}', 1);
  excerpt('threshold.fail', 'if value <', '}');
  excerpt('recovery', 'match check', '}');
  excerpt('recovery.value', 'let mut value = match', '};');
  excerpt('attendance', '_response = _response.add_event', '_response = _response.add_attribute');
  excerpt('relay', '_response = _response.add_message', '}));');
  excerpt('relay.query', 'let mut here', ')?);');
  excerpt('token-view', 'let mut info', 'return Ok');
  excerpt('remote', 'let mut msg = to_json_binary', '}));');
  excerpt('remote.read', 'let mut msg = Read', ')?);');
  excerpt('envelope', '_response = _response.add_message', '}));');
  excerpt('factory', '_response = _response.add_submessage', '});');
  excerpt('factory.parse', 'let mut result', 'CHILD.save');
  excerpt('callback', 'match msg.id', '}');
  excerpt('callback.send', '_response = _response.add_submessage', '});');
  excerpt('callback.error', 'LAST_ERROR.save(ctx.deps.storage, &(msg.');
  excerpt('dispatch', '_response = _response.add_submessage', '});');
  excerpt('dispatch.inline', 'pub fn reply_inline_', '}');
  excerpt('display', 'pub fn query_value_impl', '}');
  excerpt('even', 'COUNT.update', '})?;');
  excerpt('even.step', 'pub fn step', '}');
  excerpt('library', 'pub struct Book', '}', 1);
  excerpt('echo', 'pub fn query_height_impl', '}');
  diagnostic('sender', 'Echo.cws', '$env.block.height', '$info.sender');
  diagnostic('syntax', 'Echo.cws', '$env.block.height', '');
  diagnostic('missing', 'Display.cws', '  exec #set(value: U32) { $state.value = value; }', '');
  checkPages();
  const serialized = JSON.stringify(output, null, 2) + '\n';
  if (process.argv.includes('--update')) writeFileSync(snapshot, serialized);
  else {
    const previous = JSON.parse(read(snapshot));
    for (const key of new Set([...Object.keys(previous), ...Object.keys(output)])) {
      assert.deepEqual(previous[key], output[key], key + ': output changed. Review the diff after --update.');
    }
  }
  console.log(crates.size, 'crates,', Object.keys(output).length, 'verified excerpts and diagnostics');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
