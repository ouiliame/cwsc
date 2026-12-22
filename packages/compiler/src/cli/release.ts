import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { mkdtemp, rename, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import profiles from './chains.json';

export const chains = profiles;
type Profile = (typeof profiles)[number];

export function chainProfile(name: string) {
  const key = (s: string) => s.toLowerCase().replace(/[ -]/g, '');
  const profile = chains.find((p) =>
    [p.id, p.name, ...p.aliases].some((s) => key(s) === key(name))
  );
  if (!profile)
    throw Error(
      'Unknown chain. Expected ' + chains.map((p) => p.id).join(', ')
    );
  if (!profile.version)
    throw Error(`${profile.name}: no checker profile. ${profile.note}`);
  return profile;
}

function run(
  cmd: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}
) {
  const result = Bun.spawnSync(cmd, {
    ...options,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (!result.success)
    throw Error(`${cmd[0]} failed: ${result.stderr}${result.stdout}`.trim());
  return result.stdout.toString().trim();
}

export function checkChain(profile: Profile, paths: string[]) {
  const { version, capabilities, limits } = profile;
  if (!version || !capabilities || !paths.length)
    throw Error('Missing profile or Wasm');
  const dir = process.env.CWSC_CHECKERS;
  const tool = dir
    ? resolve(dir, version, 'bin/cosmwasm-check')
    : 'cosmwasm-check';
  if (
    !Bun.which(tool) ||
    run([tool, '--version']).split(/\s+/).at(-1) !== version
  )
    throw Error(
      `${profile.name} needs cosmwasm-check ${version}. Install with cargo install cosmwasm-check --locked --version ${version} or set CWSC_CHECKERS.`
    );
  run([
    tool,
    '--available-capabilities',
    capabilities,
    ...(limits ? ['--wasm-limits', JSON.stringify(limits)] : []),
    ...paths.map((p) => resolve(p)),
  ]);
  console.log(
    `${profile.id} (${profile.scope}, cosmwasm-check ${version}): ${paths.length} passed offline. ${profile.note}`
  );
}

// Decode the instruction stream independently of Binaryen. Rust also embeds
// arbitrary data bytes, so searching for the 0xfc prefix is insufficient.
export function checkInstructions(path: string) {
  run([
    'bunx',
    '--package',
    'wabt@1.0.39',
    'wasm-validate',
    '--disable-bulk-memory',
    '--disable-simd',
    '--disable-reference-types',
    '--disable-multi-value',
    '--disable-saturating-float-to-int',
    path,
  ]);
}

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

export async function validate(path: string, required: string[] = []) {
  checkInstructions(path);
  const bytes = await Bun.file(path).arrayBuffer();
  const wasm = await WebAssembly.compile(bytes);
  for (const item of WebAssembly.Module.imports(wasm))
    if (
      item.kind !== 'function' ||
      item.module !== 'env' ||
      !host.has(item.name)
    )
      throw Error(`Unexpected import ${item.module}.${item.name}`);
  const functions = WebAssembly.Module.exports(wasm).filter(
    (e) => e.kind === 'function'
  );
  for (const name of [
    'instantiate',
    'interface_version_8',
    'allocate',
    'deallocate',
    ...required,
  ])
    if (!functions.some((e) => e.name === name))
      throw Error('Missing export ' + name);
  const buffer = Buffer.from(bytes);
  if (
    /\/(home|Users|private|tmp|root)\/|[A-Z]:\\Users\\/.test(
      buffer.toString('latin1')
    )
  )
    throw Error('Local path in release Wasm. Check Cargo path remapping.');
  return createHash('sha256').update(buffer).digest('hex');
}

export async function release(dir: string, target: string) {
  const cargo = resolve(process.env.CARGO_HOME ?? join(homedir(), '.cargo'));
  const name = basename(dir).replaceAll('-', '_');
  const remap = [
    `--remap-path-prefix=${cargo}=/cargo`,
    `--remap-path-prefix=${target}=/target`,
    `--remap-path-prefix=${process.cwd()}=/cwscript`,
  ];
  const env = {
    ...process.env,
    CARGO_TARGET_DIR: target,
    CARGO_ENCODED_RUSTFLAGS: [
      '-C',
      'link-arg=--import-undefined',
      ...remap,
    ].join('\x1f'),
  };
  run(['cargo', 'wasm'], { cwd: dir, env });
  const raw = join(target, 'wasm32-unknown-unknown/release', name + '.wasm');
  const temp = await mkdtemp(join(dir, '.release-'));
  try {
    const path = join(temp, name + '.wasm');
    run([
      'bunx',
      '--package',
      'binaryen@132.0.0',
      'wasm-opt',
      raw,
      '-Oz',
      '--llvm-memory-copy-fill-lowering',
      '--strip-target-features',
      '--strip-debug',
      '-o',
      path,
    ]);
    const rust = await Bun.file(join(dir, 'src/lib.rs')).text();
    const required = ['execute', 'query', 'migrate', 'reply', 'sudo'].filter(
      (n) => rust.includes('pub fn ' + n + '(')
    );
    const hash = await validate(path, required);
    const file = join(dir, 'contract.wasm');
    await rename(path, file);
    await Bun.write(join(dir, 'SHA256SUMS'), hash + '  contract.wasm\n');
    return file;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
