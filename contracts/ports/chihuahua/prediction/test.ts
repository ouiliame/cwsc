import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { root, run } from '../../cosmoshub/sg721-base/build';

const rev = 'fe07b4372e88bcaba180e3c8f58e7ff06014c774';
const sha = '43530c356b5079a4a4332d95520e092678f999301bd76adf27d6e11cf56f15cf';
const dir = import.meta.dir;
const build = join(dir, 'build');
const upstream = join(build, 'upstream');
mkdirSync(upstream, { recursive: true });
const archive = Bun.file(join(build, 'predict.tar.gz'));
if (!(await archive.exists())) {
  const result = await fetch(
    'https://codeload.github.com/ChihuahuaChain/predict/tar.gz/' + rev,
  );
  if (!result.ok) throw Error('Prediction archive ' + result.status);
  await Bun.write(archive, result);
}
if (Bun.SHA256.hash(await archive.bytes(), 'hex') !== sha)
  throw Error('Unexpected prediction archive');
run(upstream, 'tar', '-xzf', archive.name!, '--strip-components=1');
run(upstream, 'cargo', 'test', '--lib', '--locked');
run(root, 'bun', 'packages/compiler/src/cli.ts', 'build', '--release', dir);
run(
  root,
  'bun',
  'packages/compiler/src/cli.ts',
  'check',
  '--chain',
  'chihuahua-1',
  join(build, 'prediction/contract.wasm'),
);

const suite = join(build, 'replay');
for (const file of ['lib.rs', 'msg.rs', 'state.rs', 'error.rs', 'tests.rs']) {
  await Bun.write(
    join(suite, 'src', file),
    Bun.file(join(upstream, 'contracts/prediction/src', file)),
  );
}
await Bun.write(
  join(suite, 'src/contract.rs'),
  Bun.file(join(dir, 'bridge.rs')),
);
await Bun.write(
  join(suite, 'Cargo.toml'),
  `[package]
name = "prediction-replay"
version = "0.1.0"
edition = "2021"
publish = false
[dependencies]
prediction = { path = "../prediction" }
cosmwasm-schema = "~1.5.0"
cosmwasm-std = "~1.5.0"
cw-storage-plus = "1.2"
cw-utils = "1.0.3"
cw-multi-test = "0.20.1"
thiserror = "1"
`,
);
run(suite, 'cargo', 'test', '--lib');
