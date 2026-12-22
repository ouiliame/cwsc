import { resolve } from 'node:path';
import { $ } from 'bun';

// Host interface used by cosmwasm-std 1.5 with the cosmwasm_1_3 feature.
// Reject other imports even if the linker accepts undefined symbols.
const host = new Set([
  'abort',
  'addr_validate',
  'addr_canonicalize',
  'addr_humanize',
  'db_read',
  'db_write',
  'db_remove',
  'db_scan',
  'db_next',
  'ed25519_verify',
  'ed25519_batch_verify',
  'secp256k1_verify',
  'secp256k1_recover_pubkey',
  'debug',
  'query_chain',
]);
const target = resolve(process.env.CARGO_TARGET_DIR ?? '../../.cache/target');
const manifests = await $`bash scripts/build-contracts.sh`.text();
for (const manifest of manifests.trim().split(/\r?\n/)) {
  const dir = resolve(manifest, '..');
  await $`CARGO_TARGET_DIR=${target} cargo wasm`.cwd(dir);
  const name = dir.split(/[\\/]/).pop()!.replaceAll('-', '_');
  const bytes = await Bun.file(
    `${target}/wasm32-unknown-unknown/release/${name}.wasm`
  ).arrayBuffer();
  const wasm = await WebAssembly.compile(bytes);
  for (const item of WebAssembly.Module.imports(wasm)) {
    if (
      item.kind !== 'function' ||
      item.module !== 'env' ||
      !host.has(item.name)
    ) {
      throw new Error(`Unexpected import ${item.module}.${item.name}`);
    }
  }
  const functions = WebAssembly.Module.exports(wasm).filter(
    (e) => e.kind === 'function'
  );
  for (const name of [
    'instantiate',
    'execute',
    'query',
    'interface_version_8',
    ...(/pub fn reply\(/.test(await Bun.file(resolve(dir, 'src/lib.rs')).text())
      ? ['reply']
      : []),
  ]) {
    if (!functions.some((e) => e.name === name))
      throw new Error('Missing export ' + name);
  }
  console.log(`pass wasm   ${name} (${bytes.byteLength} bytes)`);
}
