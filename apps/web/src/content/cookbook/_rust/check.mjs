// Run the inline test cases against a fresh build of the generated Rust.
// Nothing under the source tree needs a generated Cargo.toml or lockfile.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import cases from '../_cases.json' with { type: 'json' };

const book = resolve(import.meta.dirname, '..');
const root = resolve(book, '../../../../..');
const project = mkdtempSync(join(tmpdir(), 'cwscript-cookbook-'));
try {
  const files = [];
  mkdirSync(join(project, 'src'));
  for (const dir of ['contracts', '../security/contracts']) {
    const folder = resolve(book, dir);
    for (const file of readdirSync(folder).filter((f) => f.endsWith('.cws'))) {
      files.push(file.slice(0, -4));
      copyFileSync(join(folder, file), join(project, 'src', file));
    }
  }
  assert.deepEqual(files.sort(), Object.keys(cases).sort(), 'One case per contract');
  const config = { name: 'cookbook', sourceDir: 'src', buildDir: 'build', version: '0.0.1' };
  writeFileSync(join(project, 'cwsproject.json'), JSON.stringify(config));
  execFileSync('bun', ['run', 'cwsc', 'build', project], { cwd: root, stdio: 'inherit' });

  let manifest = `[package]
name = "cookbook-replay"
version = "0.0.0"
edition = "2021"

[dependencies]
cosmwasm-std = "~1.5.0"
cw-multi-test = { version = "0.20.1", features = ["cosmwasm_1_1"] }
serde_json = "1"
`;
  let tests = readFileSync(join(import.meta.dirname, 'replay.rs'), 'utf8');
  for (const name of files) {
    const crate = name.replace(/(?!^)[A-Z]/g, '-$&').toLowerCase();
    const mod = crate.replaceAll('-', '_');
    const lib = readFileSync(join(project, 'build', crate, 'src/lib.rs'), 'utf8');
    const reply = lib.includes('pub fn reply(') ? '.with_reply(c::reply)' : '';
    manifest += `${crate} = { path = "../build/${crate}", features = ["library"] }\n`;
    tests += `
#[test]
fn run_${mod}() {
    use ${mod}::${mod}::contract as c;
    let contract = ContractWrapper::new(c::execute, c::instantiate, c::query)${reply};
    let cases: Value = serde_json::from_str(include_str!("../cases.json")).unwrap();
    check("${name}", Box::new(contract), cases["${name}"].clone());
}
`;
  }
  const runner = join(project, 'replay');
  mkdirSync(join(runner, 'src'), { recursive: true });
  writeFileSync(join(runner, 'src/lib.rs'), tests);
  writeFileSync(join(runner, 'Cargo.toml'), manifest);
  writeFileSync(join(runner, 'cases.json'), JSON.stringify(cases));
  execFileSync('cargo', ['test', '--lib'], { cwd: runner, stdio: 'inherit' });
} finally {
  rmSync(project, { recursive: true, force: true });
}
