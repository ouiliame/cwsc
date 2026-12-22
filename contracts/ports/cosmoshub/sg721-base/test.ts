import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { build, run } from './build';

const rev = 'd1388140e33d36402fe30bc90f748f3eca2d3511';
const digest =
  '75385b6d14307141d5b38bdac806c40a31a68fdca219694612ed74ec7920d3f1';
const dir = import.meta.dir;
const upstream = join(dir, 'build/launchpad');
const archive = Bun.file(join(dir, 'build/launchpad.tar.gz'));
await build();
if (!(await archive.exists())) {
  const result = await fetch(
    'https://codeload.github.com/public-awesome/launchpad/tar.gz/' + rev,
  );
  if (!result.ok) throw Error('Launchpad archive ' + result.status);
  await Bun.write(archive, result);
}
if (
  createHash('sha256')
    .update(await archive.bytes())
    .digest('hex') !== digest
)
  throw Error('Unexpected Launchpad archive');
mkdirSync(upstream, { recursive: true });
run(upstream, 'tar', '-xzf', archive.name!, '--strip-components=1');
const test = (...args: string[]) =>
  run(
    upstream,
    'cargo',
    'test',
    '-p',
    'test-suite',
    '--lib',
    ...args,
    'sg721_base::',
  );
console.log('Original SG721 suite');
test('--locked');

// Both implementations see the same JSON cases in addition to the original tests.
// Only the factory's SG721 code registration changes between the two runs.
const suite = join(upstream, 'test-suite');
const manifest = Bun.file(join(suite, 'Cargo.toml'));
const tests = Bun.file(
  join(suite, 'src/sg721_base/tests/integration_tests.rs'),
);
const boxes = Bun.file(join(suite, 'src/common_setup/contract_boxes.rs'));
await Bun.write(manifest, (await manifest.text()) + '\nserde_json = "1"\n');
const original = (await tests.text()).trimEnd();
if (!original.endsWith('}')) throw Error('Missing test module');
await Bun.write(
  tests,
  original.slice(0, -1) +
    (await Bun.file(join(dir, 'parity.rs')).text()) +
    '\n}\n',
);
console.log('SG721 and additional JSON cases');
test();
const old = await boxes.text();
if (old.split('sg721_base::entry::').length !== 4)
  throw Error('Unexpected contract setup');
await Bun.write(
  manifest,
  (await manifest.text()) +
    'hub-collection = { path = "../../hub-collection" }\n',
);
await Bun.write(
  boxes,
  old.replaceAll('sg721_base::entry::', 'hub_collection::'),
);
console.log('CWScript collection with identical tests');
test();
