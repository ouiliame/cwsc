import { resolve } from 'node:path';
import { strict as assert } from 'node:assert';
import { antlrBrowser } from '../browser-plugin';

const root = resolve(import.meta.dir, '..');
const options: Bun.BuildConfig = {
  entrypoints: [resolve(root, 'index.ts')],
  target: 'browser',
  minify: true,
  plugins: [antlrBrowser],
};
// Keep AST and semantic checks in the measurement. Exclude only the
// compiler's parser entry and its transitive dependencies.
const measured = await Bun.build({
  ...options,
  external: ['../compiler/src/parser/CWScriptParser'],
});
if (!measured.success)
  throw new AggregateError(measured.logs, 'Engine size check failed');
const size = measured.outputs[0].size;
assert.ok(size < 1_000_000, 'Engine exceeds 1 MB excluding parser');
console.log('Engine excluding parser:', size, 'bytes');

const build = await Bun.build({
  ...options,
  outdir: resolve(root, 'dist'),
  naming: 'engine.js',
});
if (!build.success)
  throw new AggregateError(build.logs, 'Browser bundle failed');
const [bundle] = build.outputs;
const { Chain, inspect } = (await import(
  bundle.path
)) as typeof import('../index');
const source = await Bun.file(
  resolve(root, '../../contracts/examples/counter/src/Counter.cws')
).text();
assert.equal(inspect(source).name, 'Counter');
const chain = new Chain();
const init = chain.instantiate('alice', chain.storeCode(source), {});
assert.equal(init.ok, true);
assert.equal(chain.execute('alice', init.address, { increment: {} }).ok, true);
assert.equal(chain.replay().query(init.address, { count: {} }).data, 1);
const digestSource =
  'contract Hash { #instantiate() {} query #digest(data: Binary) -> String { return Hex.encode(sha256(data)); } }';
const hash = chain.instantiate('alice', chain.storeCode(digestSource), {});
assert.equal(
  chain.query(hash.address, { digest: { data: 'YWJj' } }).data,
  'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
);
console.log(
  'Browser module including parser:',
  bundle.size,
  'bytes. Counter replay passed.'
);
