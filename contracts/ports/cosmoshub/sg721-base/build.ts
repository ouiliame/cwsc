import { join, resolve } from 'node:path';
import {
  checkChain,
  chainProfile,
  release,
} from '../../../../packages/compiler/src/cli/release';

export const root = resolve(import.meta.dir, '../../../..');
export const target = resolve(
  process.env.CARGO_TARGET_DIR ?? join(root, '.cache/target'),
);
export function run(cwd: string, ...cmd: string[]) {
  const result = Bun.spawnSync(cmd, {
    cwd,
    stdout: 'inherit',
    stderr: 'inherit',
    env: { ...process.env, CARGO_TARGET_DIR: target },
  });
  if (!result.success) throw Error(cmd.join(' ') + ' failed');
}

export const adapter = join(import.meta.dir, 'build/hub-collection');

export async function build() {
  run(root, 'bun', 'packages/compiler/src/cli.ts', 'build', import.meta.dir);
  const core = join(import.meta.dir, 'build/collection');
  const path = join(core, 'src/lib.rs');
  const rust = await Bun.file(path).text();
  // SG721 encodes its freeze command as a unit variant. Rust still accepts
  // the existing empty-brace match pattern.
  const unit = 'FreezeCollectionInfo {},';
  if (rust.split(unit).length !== 2)
    throw Error('Recheck the unit variant against the generated Rust.');
  await Bun.write(path, rust.replace(unit, 'FreezeCollectionInfo,'));
  await Bun.write(
    join(adapter, 'src/lib.rs'),
    Bun.file(join(import.meta.dir, 'adapter.rs')),
  );
  await Bun.write(
    join(adapter, '.cargo/config.toml'),
    Bun.file(join(core, '.cargo/config.toml')),
  );
  await Bun.write(
    join(adapter, 'Cargo.toml'),
    `[package]
name = "hub-collection"
version = "0.1.0"
edition = "2021"
license = "Apache-2.0"
publish = false
[lib]
crate-type = ["cdylib", "rlib"]
[dependencies]
collection = { path = "../collection", features = ["library"] }
cosmwasm-std = "~1.5.0"
url = "=2.5.4"
[profile.release]
lto = true
codegen-units = 1
opt-level = "s"
overflow-checks = true
panic = "abort"
`,
  );
}

if (import.meta.main) {
  await build();
  const file = await release(adapter, target);
  checkChain(chainProfile('cosmoshub-4'), [file]);
  console.log(file);
}
