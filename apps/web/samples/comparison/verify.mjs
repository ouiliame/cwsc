import { compile } from 'cwsc/browser';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { count } from './lines.mjs';

const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
const temp = mkdtempSync(join(tmpdir(),'cwscript-comparison-'));
for (const name of ['Tally','Reading']) {
  const source = read('../reference/src/'+name+'.cws');
  const id = name.toLowerCase();
  const rust = read(id+'.rs');
  const {files, diagnostics} = compile(source);
  if (diagnostics.length) throw Error(JSON.stringify(diagnostics));
  console.log(name, {cwscript:count(source), rust:count(rust), generated:count(files['src/lib.rs'])});
  const cwd = join(temp,id);
  mkdirSync(join(cwd,'src'), {recursive:true});
  mkdirSync(join(cwd,'tests'));
  const manifest = files['Cargo.toml'].replace('[features]', '[features]\ntest-tally = []\ntest-reading = []');
  writeFileSync(join(cwd,'Cargo.toml'), manifest);
  writeFileSync(join(cwd,'src/lib.rs'), files['src/lib.rs']);
  writeFileSync(join(cwd,'tests/compare.rs'), read('compare.rs'));
  writeFileSync(join(cwd,'tests/written.rs'), rust);
  execFileSync('rustfmt',['--edition','2021','--check','tests/written.rs'], {cwd,stdio:'inherit'});
  execFileSync('cargo',['test','--quiet','--features','test-'+id,'--test','compare'], {
    cwd,stdio:'inherit',env:{...process.env,CARGO_TARGET_DIR:process.env.CARGO_TARGET_DIR ?? join(temp,'target')},
  });
}
