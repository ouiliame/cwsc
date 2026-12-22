import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, resolve } from 'node:path';
import { inspect } from '../../engine/program';

const pkg = resolve(import.meta.dir, '..');
const root = resolve(pkg, '../..');
const dir = resolve(pkg, 'artifacts');
const verify = process.argv.includes('--verify');
const target = resolve(process.env.CARGO_TARGET_DIR ?? resolve(root, '.cache/target'));
const inputs = [
  ['counter', 'counter/src/Counter', 'counter'],
  ['atomic-swap', 'atomic-swap/src/AtomicSwap', 'atomic_swap'],
  ['cw20', 'cw20-token/src/CW20Token', 'cw20_token'],
  ['cw721', 'cw721-nft/src/CW721Nft', 'cw721_nft'],
  ['inheritance', 'lang-features/src/Inheritance', 'inheritance'],
  ['terraswap-factory', 'terraswap/src/TerraswapFactory', 'terraswap_factory'],
  ['terraswap-pair', 'terraswap/src/TerraswapPair', 'terraswap_pair'],
  ['terraswap-token', 'terraswap/src/TerraswapToken', 'terraswap_token'],
];

function build() {
  // Keep generated Rust, locks and all example builds out of the working tree.
  mkdirSync(resolve(pkg, '.cache'), { recursive: true });
  const stage = mkdtempSync(resolve(pkg, '.cache/build-'));
  try {
    for (const file of ['tsconfig.json', 'packages/compiler', 'contracts/examples', 'packages/registry']) {
      cpSync(resolve(root, file), resolve(stage, file), {
        recursive: true,
        filter: (path) => !['build', 'target', 'trans', 'dist', 'node_modules', '.cache', '.turbo'].includes(basename(path)),
      });
    }
    // Cargo merges target flags with the generated crate's linker flags.
    // Rust panic strings otherwise expose the absolute Cargo registry path.
    const cargo = resolve(process.env.CARGO_HOME ?? resolve(homedir(), '.cargo'));
    const run = Bun.spawnSync(['bun', 'scripts/check-wasm.ts'], {
      cwd: resolve(stage, 'packages/compiler'),
      stdout: 'pipe',
      stderr: 'inherit',
      env: {
        ...process.env,
        CARGO_TARGET_DIR: target,
        CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS: `--remap-path-prefix=${cargo}=/cargo --remap-path-prefix=${stage}=/cwscript --remap-path-prefix=${target}=/target`,
      },
    });
    const log = run.stdout.toString();
    console.log(log.trim());
    if (!run.success) throw Error('Release Wasm check failed');
    for (const [, , crate] of inputs) {
      if (!log.includes(`pass wasm   ${crate} (`)) throw Error(`No fresh build of ${crate}`);
    }
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (!verify) build();
const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const catalog = [];
const checksums = [];
const files = new Map<string, string | Uint8Array>();
for (const [id, path, crate] of inputs) {
  const file = id + '.wasm';
  const bytes = readFileSync(
    verify ? resolve(dir, file) : resolve(target, 'wasm32-unknown-unknown/release', crate + '.wasm')
  );
  if (
    /\/(home|Users|private|tmp|root)\/|[A-Z]:\\Users\\/.test(bytes.toString('latin1')) ||
    bytes.includes(root)
  )
    throw Error(`Local path in ${file}. Check Cargo path remapping.`);
  const source = readFileSync(resolve(root, 'contracts/examples', path + '.cws'), 'utf8');
  // Only metadata needs the single-file inspector. Preserve editor offsets
  // while omitting the shared TerraSwap type import. Cargo sees the original.
  const imports = [...source.matchAll(/^import .* from "(.*)"$/gm)];
  const deps = imports.map(([_, file]) =>
    digest(readFileSync(resolve(root, 'contracts/examples', path, '..', file)))
  );
  const description = inspect(source.replace(/^import .*$/gm, (s) => ' '.repeat(s.length)));
  const sha256 = digest(bytes);
  catalog.push({ id, sha256, source, deps, description });
  checksums.push(`${sha256}  ${file}`);
  if (!verify) files.set(file, bytes);
}
files.set('catalog.json', JSON.stringify(catalog, null, 2) + '\n');
files.set('SHA256SUMS', checksums.join('\n') + '\n');
for (const [name, contents] of files) {
  const path = resolve(dir, name);
  if (!verify) await Bun.write(path, contents);
  else if (readFileSync(path, 'utf8') !== contents)
    throw Error(`Stale ${name}. Run bun run artifacts.`);
}
console.log(`${catalog.length} release modules ${verify ? 'verified' : 'recorded'}`);
