import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const cli = resolve(import.meta.dir, '../../compiler/src/cli.ts');
const cache = resolve(import.meta.dir, '../.cache');
mkdirSync(cache, { recursive: true });
function run(args: string[], cwd: string, source = '') {
  const p = Bun.spawnSync([process.execPath, cli, ...args], {
    cwd,
    stdin: Buffer.from(source),
  });
  return { status: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

test('checks and invalid selections leave every file untouched', () => {
  const cwd = mkdtempSync(join(cache, 'project-'));
  try {
    const original = 'contract Counter{#instantiate(){}}';
    const file = join(cwd, 'a.cws');
    writeFileSync(file, original);
    writeFileSync(join(cwd, 'b.cws'), 'contract Broken {');
    expect(run(['fmt', '--check', 'a.cws'], cwd).status).toBe(1);
    expect(run(['fmt', '.'], cwd).err).toContain('b.cws:1:');
    expect(readFileSync(file, 'utf8')).toBe(original);
    const target = run(['fmt', '--stdout', 'a.cws'], cwd).out;
    expect(run(['fmt', '-'], cwd, original).out).toBe(target);
    expect(run(['fmt', 'a.cws'], cwd).status).toBe(0);
    expect(readFileSync(file, 'utf8')).toBe(target);
    expect(run(['fmt', '--check', 'a.cws'], cwd).status).toBe(0);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('lint JSON and explanations, generated docs and clients respect project directories', () => {
  const cwd = mkdtempSync(join(cache, 'app-'));
  try {
    writeFileSync(
      join(cwd, 'cwsproject.json'),
      JSON.stringify({
        name: 'test',
        version: '0.0.1',
        sourceDir: 'contracts',
        buildDir: 'generated',
      })
    );
    mkdirSync(join(cwd, 'contracts'));
    writeFileSync(
      join(cwd, 'contracts', 'Example.cws'),
      '/// A local example.\ncontract Example { #instantiate() {} exec #set(name: String) { let a = Addr.unchecked(name); } }'
    );
    const report = run(['lint', '--json'], cwd);
    expect(report.status).toBe(1);
    expect(JSON.parse(report.out)).toMatchObject([
      { code: 'unchecked-address', line: 2 },
    ]);
    expect(run(['lint', '--explain', 'unchecked-address'], cwd).out).toContain(
      'Addr.validate!'
    );
    expect(run(['doc'], cwd).status).toBe(0);
    expect(readFileSync(join(cwd, 'generated/doc/Example.md'), 'utf8')).toContain(
      'A local example.'
    );
    expect(run(['client'], cwd).status).toBe(0);
    expect(
      readFileSync(join(cwd, 'generated/client/example/client.ts'), 'utf8')
    ).toContain('export type ExecuteMsg');
    expect(
      JSON.parse(
        readFileSync(join(cwd, 'generated/client/example/schema.json'), 'utf8')
      ).definitions.ExecuteMsg
    ).toBeDefined();
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
