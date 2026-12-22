import { $ } from 'bun';
import { basename, dirname, resolve } from 'node:path';
import { copyFile, rename } from 'node:fs/promises';
import {
  chains,
  checkChain,
  checkInstructions,
  validate,
} from '../src/cli/release';

const target = resolve(process.env.CARGO_TARGET_DIR ?? '../../.cache/target');
const log =
  await $`CARGO_TARGET_DIR=${target} bash scripts/build-contracts.sh --release`.text();
const paths = log.trim().split(/\r?\n/);
if (paths.length !== 8) throw Error('Expected eight release contracts');
for (const path of paths) {
  const name = basename(dirname(path)).replaceAll('-', '_');
  const hash = await validate(path, ['execute', 'query']);
  const sums = await Bun.file(resolve(dirname(path), 'SHA256SUMS')).text();
  if (sums !== hash + '  contract.wasm\n')
    throw Error('Checksum mismatch for ' + name);
  // The simulator consumes the top-level target files. Break Cargo's hard
  // link before replacing them so the cached compiler outputs stay intact.
  const dest = resolve(
    target,
    'wasm32-unknown-unknown/release',
    name + '.wasm'
  );
  const temp = dest + '.' + process.pid;
  await copyFile(path, temp);
  await rename(temp, dest);
  console.log(`pass wasm   ${name} (${Bun.file(dest).size} bytes) ${hash}`);
}
if (process.env.CWSC_CHECKERS)
  for (const profile of chains) if (profile.version) checkChain(profile, paths);

// A valid module containing memory.copy must fail even on a browser or Node
// version that implements bulk memory. This guards against ignored flags.
const copy = Buffer.from(
  '0061736d010000000104016000000302010005030100010a0e010c00410041004100fc0a00000b',
  'hex'
);
if (!WebAssembly.validate(copy)) throw Error('Broken bulk memory fixture');
const probe = resolve(target, 'bulk-memory-' + process.pid + '.wasm');
await Bun.write(probe, copy);
try {
  let rejected = false;
  try {
    checkInstructions(probe);
  } catch (e) {
    if (!String(e).includes('unexpected opcode')) throw e;
    rejected = true;
  }
  if (!rejected) throw Error('Bulk memory unexpectedly passed validation');
} finally {
  await Bun.file(probe).delete();
}
