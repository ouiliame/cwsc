import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { inspect } from '../../engine';
import { compile } from '../src/browser';
import { compileFile, parse } from '../src/compiler';

const start =
  'contract Meter {\n  state { count: U32 }\n  #instantiate() {}\n  ';

// Each repair goes back through the shared parser and both front ends.
// The fourth column names the actionable part of the diagnostic.
const mistakes = [
  [
    'missing exec prefix',
    'exec reset() {}',
    'exec #reset() {}',
    'Write exec #reset',
  ],
  [
    'missing query prefix',
    'query read() { return 1; }',
    'query #read() { return 1; }',
    'Write query #read',
  ],
  [
    'missing parameter type',
    'exec #set(n) {}',
    'exec #set(n: U32) {}',
    'n: U32',
  ],
  [
    'duplicate parameter',
    'exec #set(n: U32, n: U32) {}',
    'exec #set(n: U32) {}',
    'Rename it',
  ],
  [
    'missing field colon',
    'state { total U32 }',
    'state { total: U32 }',
    'total: U32',
  ],
  [
    'missing value',
    'exec #set() { let n = ; }',
    'exec #set() { let n = 0; }',
    'expression such as 0',
  ],
  [
    'unclosed parameters',
    'exec #set(n: U32 {}',
    'exec #set(n: U32) {}',
    'Add )',
  ],
  [
    'missing return value',
    'query #n() -> U32 { return; }',
    'query #n() -> U32 { return 0; }',
    'return 0',
  ],
  [
    'implicit return',
    'query #n() -> U32 { $state.count }',
    'query #n() -> U32 { return $state.count; }',
    'Write return',
  ],
  [
    'sender in a query',
    'query #who() -> Addr { return $info.sender; }',
    'query #who(who: Addr) -> Addr { return who; }',
    'Pass an address',
  ],
  [
    'query write',
    'query #set() { $state.count = 1; }',
    'exec #set() { $state.count = 1; }',
    'Move this write',
  ],
  [
    'query event',
    'query #record() { emit event(x=1); }',
    'exec #record() { emit event(x=1); }',
    'Use an exec handler',
  ],
  [
    'wrong result type',
    'query #n() -> Bool { return $state.count; }',
    'query #n() -> U32 { return $state.count; }',
    '-> U32',
  ],
  [
    'quoted integer',
    'exec #set() { $state.count = "1"; }',
    'exec #set() { $state.count = 1; }',
    'integer without quotes',
  ],
  [
    'out of range',
    'exec #set() { $state.count = 4294967296; }',
    'exec #set() { $state.count = 4294967295; }',
    'at most 4294967295',
  ],
  [
    'duplicate state',
    'state { count: U32 }',
    'state { total: U32 }',
    'Rename one',
  ],
  [
    'duplicate handler',
    'exec #reset() {} exec #reset() {}',
    'exec #reset() {}',
    'remove the duplicate',
  ],
  ['missing handler body', 'exec #reset()', 'exec #reset() {}', 'Add { ... }'],
  [
    'wrong sender variable',
    'exec #set() { let a = $sender; }',
    'exec #set() { let a = $info.sender; }',
    'Use $info.sender',
  ],
  [
    'reply data outside reply',
    'exec #save() { let a = $data; }',
    'reply.success save() { let a = $data; }',
    'inside a reply.success handler',
  ],
];

for (const [label, broken, fixed, repair] of mistakes) {
  test(label + ' has a located repair in the compiler and engine', () => {
    const bad = start + broken + '\n}';
    const good = start + fixed + '\n}';
    const result = compile(bad);
    expect(result.files).toEqual({});
    const issue = result.diagnostics.find((d) => d.severity === 'error')!;
    expect(issue.line).toBe(4);
    expect(issue.column).toBeGreaterThan(2);
    expect(issue.message).toContain(repair);
    expect(() => inspect(bad)).toThrow(issue.message);
    expect(compile(good).diagnostics).toEqual([]);
    expect(inspect(good).name).toBe('Meter');
  });
}

test('queries return data without an execution response builder', () => {
  const bad =
    start + 'query #read() -> U32 { let data = $res.data; return 1; }\n}';
  const result = compile(bad);
  expect(result.files).toEqual({});
  expect(result.diagnostics[0].message).toContain(
    'Queries have no response builder'
  );
  expect(() => inspect(bad)).toThrow(result.diagnostics[0].message);
});

test('Wasm calls report missing or unexpected fields with the right signature', () => {
  for (const [call, problem, repair] of [
    [
      'migrate(target, msg=payload)',
      'missing argument new_code_id',
      '#migrate(address, new_code_id, encoded_message)',
    ],
    [
      'migrate(target, 1, payload, funds=[])',
      'invalid argument funds',
      'takes no funds',
    ],
    [
      'execute(target)',
      'missing argument msg',
      '#execute(address, encoded_message)',
    ],
    [
      'execute(target, payload, msg=payload)',
      'invalid argument msg',
      '#execute(address, encoded_message)',
    ],
  ]) {
    const result = compile(
      start +
        'exec #go(target: Addr, payload: Binary) { exec! Wasm.#' +
        call +
        '; }\n}'
    );
    expect(result.files).toEqual({});
    expect(result.diagnostics[0].line).toBe(4);
    expect(result.diagnostics[0].message).toContain(problem);
    expect(result.diagnostics[0].message).toContain(repair);
  }
});

test('delimiter recovery is safe at the first and last token', () => {
  expect(compile('}').diagnostics[0].message).toContain(
    'Remove the extra brace'
  );
  expect(compile(start).diagnostics[0].message).toContain('Add }');
});

test('unsupported examples retain the same location and repair in preview mode', () => {
  for (const [path, line, repair] of [
    ['kitchen-sink/KitchenSink', 33, 'Wasm.#instantiate'],
    ['kitchen-sink/TerraswapPair', 64, '@reply.success'],
    ['kitchen-sink/TerraswapToken', 30, 'msg: Binary'],
    ['lang-features/Annotations', 20, 'Exchange needs chain-specific bindings'],
    ['lang-features/CrossContract', 55, 'Wasm.#execute'],
    ['lang-features/Utilities', 18, 'String parameter'],
  ] as const) {
    const file = '../../contracts/examples/' + path.replace('/', '/src/') + '.cws';
    const source = readFileSync(file, 'utf8');
    const strict = compile(source);
    expect(strict.files).toEqual({});
    const issue = strict.diagnostics.find((d) => d.severity === 'error')!;
    expect(issue.line, file).toBe(line);
    expect(issue.message, file).toContain(repair);
    const preview = compileFile(parse(source, file), new Map(), {
      allowPlaceholders: true,
    });
    expect(preview.diagnostics).toContainEqual({
      ...issue,
      severity: 'warning',
    });
    expect(preview.files['src/lib.rs']).toContain('todo!(');
    expect(preview.files['src/lib.rs']).not.toMatch(
      /\.add_message\(\s*todo!\(/
    );
  }
}, 30000);

test('self calls require declared handlers and complete arguments', () => {
  for (const [call, problem] of [
    ['exec! $.#set()', 'missing argument n'],
    ['exec! $.#other()', 'unknown execute handler #other'],
    ['delegate_exec! #set(value=1)', 'invalid argument value'],
    ['exec! $.#set(n=1, n=2)', 'Duplicate argument n'],
    ['exec! $.#set(n=1, 2)', 'Positional arguments'],
  ]) {
    const result = compile(
      start + 'exec #set(n: U32) {}\n  exec #go() { ' + call + '; }\n}'
    );
    expect(result.files).toEqual({});
    expect(result.diagnostics[0].line).toBe(5);
    expect(result.diagnostics[0].message).toContain(problem);
  }
});

test('an imported record cannot silently substitute Binary for an unknown type', () => {
  const lib = parse('export struct Boxed {\n  value: Unknown\n}', 'values.cws');
  const target = parse(
    'import { Boxed } from "./values.cws"\n' +
      start +
      'state { box: Boxed }\n}',
    'meter.cws'
  );
  const output = compileFile(target, new Map([['./values.cws', lib]]));
  expect(output.files).toEqual({});
  expect(output.diagnostics[0]).toMatchObject({
    file: 'values.cws',
    line: 2,
    column: 10,
  });
  expect(output.diagnostics[0].message).toContain('Define Unknown or import');
});

test('inherited fields follow named type dependencies and local aliases across files', () => {
  const records = parse(
    'export struct Data { n: U32 } struct Unused { missing: Mystery }',
    'data.cws'
  );
  const base = parse(
    `import { Data as Reading } from "./data.cws"
    struct Sample { reading: Reading }
    contract Meter {
      state { sample: Sample }
      #instantiate(sample: Sample) { $state.sample = sample; }
      query #read() -> Sample { return $state.sample; }
    }`,
    'base.cws'
  );
  base.imports.set('./data.cws', records);
  const child =
    'import { Meter } from "./base.cws" contract Child extends Meter {}';
  const sources = new Map([['./base.cws', base]]);
  const actual = compileFile(parse(child, 'child.cws'), sources);
  expect(actual.diagnostics).toEqual([]);
  const inline =
    'struct Sample { reading: Reading } struct Reading { n: U32 } ' +
    base.sourceText.text.slice(base.sourceText.text.indexOf('contract Meter')) +
    ' contract Child extends Meter {}';
  expect(inspect(inline).name).toBe('Child');
  expect(actual.files).toEqual(compile(inline).files);
  const collision = compileFile(
    parse('struct Reading { n: Bool } ' + child, 'child.cws'),
    sources
  );
  expect(collision.files).toEqual({});
  expect(collision.diagnostics[0].file).toBe('base.cws');
  expect(collision.diagnostics[0].message).toContain(
    'conflicting imported type Reading'
  );
});

test('local import diagnostics distinguish missing names and errors inside the library', () => {
  const main = parse(
    'import { Record } from "./other.cws"\n' + start + '}',
    'main.cws'
  );
  const result = (text: string) =>
    compileFile(main, new Map([['./other.cws', parse(text, 'other.cws')]]));
  const typo = result('struct Records { n: U32 }');
  expect(typo.files).toEqual({});
  expect(typo.diagnostics[0].message).toContain('No declaration named Record');
  expect(typo.diagnostics[0].column).toBe(10);
  const broken = result('contract Other {\n  exec reset() {}\n}');
  expect(broken.diagnostics[0]).toMatchObject({
    file: 'other.cws',
    line: 2,
    column: 8,
  });
  expect(broken.diagnostics[0].message).toContain('Write exec #reset');
});
