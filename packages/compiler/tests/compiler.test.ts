import { afterEach, beforeAll, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { version } from '../package.json';
import { compile } from '../src/browser';
import { compileFile, parse } from '../src/compiler';

const cli = resolve('dist/cwsc.js');
const browser = resolve('dist/browser/cwsc.js');
const counter = readFileSync('../../contracts/examples/counter/src/Counter.cws', 'utf8');
const scratch: string[] = [];

function temporary() {
  mkdirSync('.cache', { recursive: true });
  const dir = mkdtempSync(resolve('.cache/run-'));
  scratch.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of scratch.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

beforeAll(() => {
  if (!existsSync(cli) || !existsSync(browser)) {
    const result = Bun.spawnSync(['bun', 'run', 'build']);
    expect(result.exitCode, result.stderr.toString()).toBe(0);
  }
});

function run(...args: string[]) {
  const result = Bun.spawnSync(['bun', cli, ...args]);
  return {
    code: result.exitCode,
    out: result.stdout.toString().trim(),
    err: result.stderr.toString(),
  };
}

for (const file of ['Cargo.toml', 'src/lib.rs', '.cargo/config.toml']) {
  test('Counter golden ' + file, () => {
    const result = compile(counter);
    expect(result.diagnostics).toEqual([]);
    const golden = readFileSync(
      'tests/golden/' + file.split('/').pop() + '.snap',
      'utf8'
    );
    expect(result.files[file]).toBe(golden);
  });
}

test('CLI scaffold, check, build and version', () => {
  expect(run('--version').out).toBe('cwsc ' + version);
  const dir = join(temporary(), 'my-counter');
  expect(run('new', dir).code).toBe(0);
  expect(run('new', dir).code).toBe(1);
  expect(readFileSync(join(dir, 'src/Counter.cws'), 'utf8')).toBe(counter);
  expect(run('check', dir).code).toBe(0);
  const suite = run('test', dir);
  expect(suite.code).toBe(0);
  expect(suite.out).toMatch(/2 passed.*0 failed/);
  expect(existsSync(join(dir, 'build'))).toBe(false);
  expect(run('build', dir).code).toBe(0);
  const output = join(dir, 'build/counter');
  writeFileSync(join(output, 'keep.txt'), 'mine');
  expect(run('build', join(dir, 'src/Counter.cws')).code).toBe(0);
  expect(readFileSync(join(output, 'keep.txt'), 'utf8')).toBe('mine');
});

test('built browser module matches CLI files and diagnostics', async () => {
  const worker: typeof import('../src/browser') = await import(browser);
  const dir = temporary();
  const file = join(dir, 'input.cws');
  for (const [name, path] of [
    ['counter', 'counter/src/Counter'],
    ['inheritance', 'lang-features/src/Inheritance'],
    ['interfaces', 'lang-features/src/Interfaces'],
    ['atomic-swap', 'atomic-swap/src/AtomicSwap'],
    ['cw20-token', 'cw20-token/src/CW20Token'],
    ['cw721-nft', 'cw721-nft/src/CW721Nft'],
  ]) {
    const source = readFileSync('../../contracts/examples/' + path + '.cws', 'utf8');
    writeFileSync(file, source);
    const result = run('build', file);
    expect(result.code, result.err).toBe(0);
    const output = worker.compile(source);
    expect(output.diagnostics).toEqual([]);
    expect(Object.keys(output.files).sort()).toEqual([
      '.cargo/config.toml',
      'Cargo.toml',
      'src/lib.rs',
    ]);
    for (const [key, value] of Object.entries(output.files)) {
      expect(value).toBe(readFileSync(join(dir, 'build', name, key), 'utf8'));
    }
  }
  const invalid =
    'contract Broken {\n  #instantiate() {\n    let x = ;\n  }\n}';
  writeFileSync(file, invalid);
  const { files, diagnostics } = worker.compile(invalid);
  expect(files).toEqual({});
  expect(diagnostics[0]).toMatchObject({
    severity: 'error',
    line: 3,
    column: 13,
  });
  for (const action of ['check', 'build']) {
    const result = run(action, file);
    expect(result.code).toBe(1);
    expect(result.err).toContain(
      'input.cws:3:13: error: ' + diagnostics[0].message
    );
    expect(result.err).toContain('let x = ;\n            ^');
  }
});

test('failed project leaves no partial crate', () => {
  const dir = join(temporary(), 'example');
  expect(run('new', dir).code).toBe(0);
  writeFileSync(
    join(dir, 'src/Z.cws'),
    'contract Z {\n  query #get() { $state.x = 1; }\n}'
  );
  const result = run('build', dir);
  expect(result.code).toBe(1);
  expect(result.err).toContain(
    'Z.cws:2:18: error: Queries cannot modify $state'
  );
  expect(existsSync(join(dir, 'build'))).toBe(false);
});

test('compiler rejects invalid contracts at the offending line', () => {
  for (const [body, message] of [
    ['query #bad() -> String {}', 'Query must return a value'],
    ['not_a_declaration', 'Expected a declaration'],
    [
      'query #invalid() -> String { return $state.count; }',
      'Query returns U32',
    ],
    ['query #sender() { return $info.sender; }', 'Queries have no sender'],
    ['query #reset() { $state.count = 0; }', 'cannot modify'],
    ['query #emit() { emit! event(x=3); }', 'cannot send'],
    ['exec #bad() { $state.unknown = 1; }', 'undeclared state field'],
    ['exec #bad() { $state.count = "no"; }', 'Expected a value of type U32'],
    ['exec #bad() { $state.count = 4294967296; }', 'exceeds the range'],
    ['exec #bad() { let x = missing; }', 'undefined'],
    ['state { count: U32 }', 'Duplicate state field'],
    ['state { item: Missing }', 'unresolved type'],
    ['exec #a() {} exec #a() {}', 'Duplicate exec'],
    ['#instantiate() {}', 'Duplicate #instantiate'],
    ['exec #bad() { f(first=1, 2); }', 'Positional arguments'],
    ['exec #bad() { @ }', 'SyntaxError'],
  ]) {
    const { files, diagnostics } = compile(
      'contract Invalid {\nstate { count: U32 }\n#instantiate() {}\n' +
        body +
        '\n}'
    );
    expect(files, body).toEqual({});
    const first = diagnostics.find((d) => d.severity === 'error');
    expect(first?.line, body).toBe(4);
    expect(first?.message, body).toContain(message);
  }
  expect(compile('').diagnostics[0].severity).toBe('error');
  expect(compile('contract Foo {} stray_text').diagnostics[0].severity).toBe(
    'error'
  );
});

test('local imports respect the path and preserve aliases across compilations', () => {
  const lib = parse('export struct Asset { amount: U32 }', 'lib.cws');
  const imports = new Map([['./lib.cws', lib]]);
  for (const name of ['CoinA', 'CoinB']) {
    const input = parse(
      `import { Asset as ${name} } from "./lib.cws"; contract Test { state { item: ${name} } #instantiate() {} }`,
      'main.cws'
    );
    expect(compileFile(input, imports).files['src/lib.rs']).toContain(
      'pub struct ' + name
    );
    expect(compileFile(input).diagnostics[0].message).toContain(
      'Cannot resolve'
    );
  }
});

test('placeholder diagnostics require explicit opt-in for partial output', () => {
  const input = parse(
    'contract Test {\n#instantiate() {\n  $state.unknown = 42;\n}\n}',
    'broken.cws'
  );
  expect(compileFile(input).files).toEqual({});
  const preview = compileFile(input, new Map(), { allowPlaceholders: true });
  expect(preview.diagnostics[0]).toMatchObject({
    severity: 'warning',
    line: 3,
    column: 3,
  });
  expect(preview.files['src/lib.rs']).toContain('todo!(');
  expect(
    compile('contract Test { #instantiate() { let text = "todo!()"; } }')
      .diagnostics
  ).toEqual([]);
});

test('partial output is limited to listed source files', () => {
  const dir = temporary();
  mkdirSync(join(dir, 'src'));
  writeFileSync(
    join(dir, 'cwsproject.json'),
    JSON.stringify({
      name: 'example',
      version: '0.1.0',
      cwsc: { allowPlaceholders: ['Old.cws'] },
    })
  );
  const source = (name: string) =>
    `contract ${name} { #instantiate() { $state.missing = 1; } }`;
  writeFileSync(join(dir, 'src/Old.cws'), source('Old'));
  const old = run('check', dir);
  expect(old.code, old.err).toBe(0);
  expect(old.err).toContain('warning: Incomplete Rust output');
  writeFileSync(join(dir, 'src/New.cws'), source('New'));
  const result = run('build', dir);
  expect(result.code).toBe(1);
  expect(result.err).toMatch(/New\.cws:1:\d+: error: Incomplete Rust output/);
  expect(existsSync(join(dir, 'build'))).toBe(false);
});

test('named events preserve positional field names', () => {
  const output = compile(
    readFileSync('../../contracts/examples/lang-features/src/ErrorsEvents.cws', 'utf8')
  );
  const rust = output.files['src/lib.rs'];
  expect(rust).toContain('Event::new("ee_swap")');
  expect(rust).toContain(
    '.add_attribute("return_amount", (amount).to_string())'
  );
});

test('CLI resolves inherited contracts in their own source and reports the declaring file', () => {
  const dir = temporary();
  mkdirSync(join(dir, 'lib'));
  const root = join(dir, 'lib', 'Root.cws');
  const middle = join(dir, 'lib', 'Middle.cws');
  const child = join(dir, 'Child.cws');
  writeFileSync(
    root,
    `interface Value { query #value() -> U32 }
export contract Root implements Value {
  state { value: U32 }
  #instantiate() { $state.value = 1; }
  query #value() -> U32 { return $state.value; }
}`
  );
  writeFileSync(
    middle,
    `import { Root as Store } from "./Root.cws"
export contract Middle extends Store {
  exec #increment() { $state.value += 1; }
}`
  );
  writeFileSync(
    child,
    `import { Middle as Parent } from "./lib/Middle.cws"
contract Child extends Parent {}`
  );
  const output = run('build', child);
  expect(output.code, output.err).toBe(0);
  const rust = readFileSync(join(dir, 'build/child/src/lib.rs'), 'utf8');
  expect(rust).toContain('VALUE.update(');
  expect(rust).toContain('let result: u32 = VALUE.load(');
  writeFileSync(
    child,
    `import { Middle as Parent } from "./lib/Middle.cws"
contract Child extends Parent {
  query #value() -> Bool { return true; }
}`
  );
  const bad = run('check', child);
  expect(bad.code).toBe(1);
  expect(bad.err).toContain(
    'Child.cws:3:21: error: query #value does not match Value'
  );
  writeFileSync(
    child,
    'import { Middle } from "./lib/Middle.cws" contract Child extends Middle {}'
  );
  writeFileSync(
    middle,
    'import { Root } from "./Root.cws"\ncontract Middle extends Root {\n  exec #reset() { $state.value = false; }\n}'
  );
  const inherited = run('check', child);
  expect(inherited.code).toBe(1);
  expect(inherited.err).toContain(
    'lib/Middle.cws:3:34: error: Expected a value of type U32'
  );
  writeFileSync(
    root,
    'export contract Root {\n  #instantiate() {\n    $state.typo = 1;\n  }\n}'
  );
  const missing = run('check', child);
  expect(missing.code).toBe(1);
  expect(missing.err).toContain(
    'lib/Root.cws:3:5: error: Incomplete Rust output'
  );
  expect(missing.err).toContain('$state.typo = 1;\n    ^');
});

test('browser and CLI reject an incompatible override before emission', async () => {
  const worker: typeof import('../src/browser') = await import(browser);
  const file = join(temporary(), 'Wrong.cws');
  const code = `interface I { exec #set(n: U32) }
contract Parent implements I { exec #set(n: U32) {} }
contract Child extends Parent {
  exec #set(value: U32) {}
}`;
  writeFileSync(file, code);
  const output = worker.compile(code);
  expect(output.files).toEqual({});
  expect(output.diagnostics[0]).toMatchObject({
    severity: 'error',
    line: 4,
    column: 13,
  });
  const result = run('build', file);
  expect(result.code).toBe(1);
  expect(result.err).toContain(
    'Wrong.cws:4:13: error: ' + output.diagnostics[0].message
  );
});

test('TerraSwap builds without placeholder permission or unresolved Rust types', () => {
  const project = '../../contracts/examples/terraswap';
  const config = JSON.parse(readFileSync(project + '/cwsproject.json', 'utf8'));
  expect(config.cwsc?.allowPlaceholders).toBeUndefined();
  const common = parse(
    readFileSync(project + '/src/common.cws', 'utf8'),
    'common.cws'
  );
  for (const name of ['TerraswapFactory', 'TerraswapPair', 'TerraswapToken']) {
    const source = parse(
      readFileSync(project + '/src/' + name + '.cws', 'utf8'),
      name + '.cws'
    );
    const result = compileFile(source, new Map([['./common.cws', common]]));
    expect(result.diagnostics, name).toEqual([]);
    const rust = result.files['src/lib.rs'];
    expect(rust).toContain('pub fn execute(');
    expect(rust).not.toMatch(
      /todo!\(|unimplemented!\(|Opaque stub|stand-in|\/\* TODO/
    );
  }
});
