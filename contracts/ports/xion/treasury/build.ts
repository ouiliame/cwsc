import { join } from 'node:path';
import {
  checkChain,
  chainProfile,
  release,
} from '../../../../packages/compiler/src/cli/release';
import { root, run, target } from '../../cosmoshub/sg721-base/build';
const dir = import.meta.dir;
export const adapter = join(dir, 'build/xion-treasury');

export async function build() {
  run(root, 'bun', 'packages/compiler/src/cli.ts', 'build', dir);
  await Bun.write(
    join(adapter, 'src/lib.rs'),
    Bun.file(join(dir, 'adapter.rs')),
  );
  await Bun.write(
    join(adapter, '.cargo/config.toml'),
    Bun.file(join(dir, 'build/treasury/.cargo/config.toml')),
  );
  await Bun.write(
    join(adapter, 'Cargo.toml'),
    `[package]
name = "xion-treasury"
version = "0.1.0"
edition = "2021"
license = "MIT"
publish = false
[lib]
crate-type = ["cdylib", "rlib"]
[dependencies]
treasury = { path = "../treasury", features = ["library"] }
cosmwasm-std = "~1.5.0"
url = "=2.5.4"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
sdk = { package = "xion-cosmos-sdk-proto", version = "=0.26.1", default-features = false, features = ["std", "xion", "cosmwasm"] }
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
  checkChain(chainProfile('xion-mainnet-1'), [file]);
  console.log(file);
}
