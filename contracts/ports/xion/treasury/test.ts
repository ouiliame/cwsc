import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { adapter, build } from './build';
import { run, target } from '../../cosmoshub/sg721-base/build';

const dir = import.meta.dir;
const rev = '941f9040224a64440f20a2b30ec955d25fdfd977';
const sha = '1458e6927519ab4f94b8c203ae78e77a60659d9e263e44c39d937272f577a30f';
const upstream = join(dir, 'build/upstream');
mkdirSync(upstream, { recursive: true });
const archive = Bun.file(join(dir, 'build/treasury.tar.gz'));
if (!(await archive.exists())) {
  const res = await fetch(
    'https://codeload.github.com/burnt-labs/treasury-contract/tar.gz/' + rev,
  );
  if (!res.ok) throw Error('Treasury archive ' + res.status);
  await Bun.write(archive, res);
}
assert.equal(Bun.SHA256.hash(await archive.bytes(), 'hex'), sha);
run(upstream, 'tar', '-xzf', archive.name!, '--strip-components=1');
run(upstream, 'cargo', 'test', '--locked', '--lib');
await build();
async function trace(cwd: string, imports: string) {
  const name = cwd === upstream ? 'original' : 'port';
  await Bun.write(
    join(cwd, 'examples', name + '.rs'),
    imports + '\n' + (await Bun.file(join(dir, 'parity.rs')).text()),
  );
  const result = Bun.spawnSync(['cargo', 'run', '--quiet', '--example', name], {
    cwd,
    env: { ...process.env, CARGO_TARGET_DIR: target },
    stderr: 'inherit',
  });
  if (!result.success) throw Error('Comparison failed on ' + name);
  return result.stdout.toString().trim().split('\n');
}
const original = await trace(
  upstream,
  'use treasury::contract::*; use cosmos_sdk_proto as proto;',
);
const port = await trace(adapter, 'use xion_treasury::*; use sdk as proto;');
assert.equal(port.length, original.length);
for (const [i, value] of port.entries())
  assert.equal(value, original[i], 'Mismatch at trace row ' + i);
console.log('Identical treasury traces across ' + port.length + ' rows');
