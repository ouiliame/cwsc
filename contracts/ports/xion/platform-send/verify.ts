import { join } from 'node:path';
import { root, run } from '../../cosmoshub/sg721-base/build';
const dir = import.meta.dir;
const crate = join(dir, 'build/platform-send');
run(root, 'bun', 'packages/compiler/src/cli.ts', 'build', '--release', dir);
run(
  root,
  'bun',
  'packages/compiler/src/cli.ts',
  'check',
  '--chain',
  'xion-mainnet-1',
  join(crate, 'contract.wasm'),
);
await Bun.write(join(crate, 'tests/wire.rs'), Bun.file(join(dir, 'wire.rs')));
run(crate, 'cargo', 'test', '--test', 'wire');
await import('./fiddle');
