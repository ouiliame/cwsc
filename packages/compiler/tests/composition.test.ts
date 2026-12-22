import { expect, test } from 'bun:test';
import { compile } from '../src/browser';
import { compileFile, parse } from '../src/compiler';

test('select the leaf, merge a chain and deduplicate a diamond', () => {
  const result = compile(`
    interface I { query #read() -> U32 }
    interface L extends I {}
    interface R extends I {}
    interface Both extends L, R {}
    contract Base {
      state { n: U32 }
      #instantiate() { $state.n = 4; }
      query #read() -> U32 { return $state.n; }
      reply.success done() {}
      migrate() {}
    }
    contract Leaf extends Middle implements Both {
      state { n: U32 }
      exec #update() { $state.n = 7; }
      reply.error done() {}
    }
    contract Middle extends Base { exec #update() { $state.n = 6; } }
  `);
  expect(result.diagnostics).toEqual([]);
  const rust = result.files['src/lib.rs'];
  expect(rust).toContain('pub mod leaf');
  expect(rust.match(/pub const N:/g)).toHaveLength(1);
  expect(rust.match(/fn exec_update_impl/g)).toHaveLength(1);
  expect(rust).toContain('reply_success_done_impl');
  expect(rust).toContain('reply_error_done_impl');
  expect(rust).toContain('fn migrate(');
  expect(rust).toContain('let result: u32');
});

test('interface signatures compare source types and report the offending token', () => {
  const spec =
    'interface Readable { query #read(address: Addr, limit?: U32) -> U32 }';
  const start =
    spec + '\ncontract Child implements Readable {\n  #instantiate() {}\n  ';
  const ok = compile(
    start + 'query #read(address: Address, limit: U32?) -> U32 { return 1; } }'
  );
  expect(ok.diagnostics).toEqual([]);
  for (const [body, message, line, column] of [
    ['', 'missing query #read', 2, 27],
    ['exec #read() {}', 'missing query #read', 2, 27],
    ['query #read() -> U32 { return 1; }', 'expected 2 parameters', 4, 14],
    [
      'query #read(limit?: U32, address: Addr) -> U32 { return 1; }',
      'expected address',
      4,
      15,
    ],
    [
      'query #read(addr: Addr, limit?: U32) -> U32 { return 1; }',
      'expected address',
      4,
      15,
    ],
    [
      'query #read(address: String, limit?: U32) -> U32 { return 1; }',
      'expected address: Addr',
      4,
      15,
    ],
    [
      'query #read(address: Addr, limit: U32) -> U32 { return 1; }',
      'expected limit: U32?',
      4,
      30,
    ],
    [
      'query #read(address: Addr, limit?: U32) -> Bool { return true; }',
      'expected result U32',
      4,
      46,
    ],
    [
      'query #read(address: Addr, limit?: U32) { return 1; }',
      'expected result U32',
      4,
      3,
    ],
    [
      'query #read([address: Addr, limit?: U32]) -> U32 { return 1; }',
      'tuple',
      4,
      14,
    ],
  ] as const) {
    const output = compile(start + body + '\n}');
    expect(output.files, body).toEqual({});
    expect(output.diagnostics[0], body).toMatchObject({
      severity: 'error',
      line,
      column,
    });
    expect(output.diagnostics[0].message, body).toContain(message);
  }
});

test('invalid composition fails even with placeholder permission', () => {
  for (const [source, reason] of [
    ['contract A extends B {}', 'Unknown contract'],
    ['contract A implements B {}', 'Unknown interface'],
    ['contract A extends B {} interface B {}', 'Expected contract'],
    ['contract A implements A {}', 'Expected interface'],
    ['contract A extends B {} contract B extends A {}', 'cycle'],
    [
      'interface A extends B {} interface B extends A {} contract C implements A {}',
      'cycle',
    ],
    ['contract A {} contract B {}', 'Ambiguous'],
    [
      'contract A { state { n: U32 } } contract B extends A { state { n: U64 } }',
      'Incompatible',
    ],
    [
      'contract A { state { n: U32 } } contract B extends A { state { n[String]: U32 } }',
      'Incompatible',
    ],
    [
      'contract A { event E(n: U32) } contract B extends A { event E(n: U64) }',
      'Incompatible',
    ],
    [
      'contract A { state { n: U32 } } contract B extends A { query #n() -> Bool { return $state.n; } }',
      'Query returns U32',
    ],
    [
      'contract A { state { n: U32 } } contract B extends A { exec #set() { $state.n = true; } }',
      'Expected a value of type U32',
    ],
    ['contract A { fn f() {} fn f() {} }', 'Duplicate fn'],
    ['contract A { exec #run() }', 'require a body'],
    [
      'interface I { exec #run() } contract A implements I { exec #run() {} } contract B extends A { exec #run(n: U32) {} }',
      'does not match I',
    ],
    [
      'interface I { exec #run() } interface J { exec #run(n: U32) } contract A implements I, J { exec #run() {} }',
      'Conflicting',
    ],
    [
      'interface I { #instantiate(a: U32) } contract A implements I { #instantiate(b: U32) {} }',
      'expected a',
    ],
    [
      'interface I { state { n: U32 } } contract A implements I {}',
      'Interfaces declare',
    ],
    [
      'interface I { query #get() -> struct { a: U32 } } contract A implements I { query #get() -> struct R { b: U32 } { return R(1); } }',
      'expected result',
    ],
  ]) {
    const result = compileFile(parse(source, 'test.cws'), new Map(), {
      allowPlaceholders: true,
    });
    expect(result.files, source).toEqual({});
    expect(
      result.diagnostics.some(
        (d) => d.severity === 'error' && d.message.includes(reason)
      ),
      JSON.stringify(result.diagnostics)
    ).toBe(true);
  }
});

test('an imported base retains its own parent, contracts and source locations', () => {
  const lib = parse(
    `interface Required { exec #inc() }
contract Root { state { n: U32 } #instantiate() { $state.n = 1; } }
export contract Base extends Root implements Required {
  exec #inc() { $state.n += 1; }
}`,
    'base.cws'
  );
  const imports = new Map([['./base.cws', lib]]);
  const run = (body: string) =>
    compileFile(
      parse(
        `import { Base as B, Required as I } from "./base.cws"
contract Child extends B implements I { ${body} }`,
        'child.cws'
      ),
      imports
    );
  expect(run('exec #inc(x: U32) {}').files).toEqual({});
  expect(run('').files['src/lib.rs']).toContain('N.update(');
  expect(
    run('exec #inc() { $state.n = 8; }').files['src/lib.rs']
  ).not.toContain('N.update(');
  expect(run('').files['src/lib.rs']).toContain('N.update(');
  const broken = parse(
    'contract Base {\n#instantiate() {\n $state.nope = 3;\n}\n}',
    'base.cws'
  );
  const result = compileFile(
    parse(
      'import { Base } from "./base.cws" contract C extends Base {}',
      'child.cws'
    ),
    new Map([['./base.cws', broken]])
  );
  expect(result.diagnostics[0]).toMatchObject({
    file: 'base.cws',
    line: 3,
    column: 2,
  });
});

test('missing messages and indirect state result mismatches are independent errors', () => {
  const result = compile(`interface Required { exec #required() }
contract Probe implements Required {
  state { mark: U32 }
  query #read() -> Bool {
    let result = $state.mark;
    return result;
  }
}`);
  expect(result.files).toEqual({});
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      line: 6,
      column: 12,
      message:
        'Query returns U32 but declares Bool. Change the result to -> U32 or return a Bool value.',
    })
  );
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      line: 2,
      column: 27,
      message: expect.stringContaining('missing exec #required'),
    })
  );
});

test('namespaced interface records reject opaque member types', () => {
  const source = `interface Orders {
    struct Order { price: Missing }
    exec #put(order: Orders.Order)
  }
  contract Book implements Orders {
    #instantiate() {}
    exec #put(order: Orders.Order) {}
  }`;
  expect(compile(source).diagnostics[0]).toMatchObject({
    line: 2,
    severity: 'error',
  });
  const good = compile(source.replace('Missing', 'U128'));
  expect(good.diagnostics).toEqual([]);
  expect(good.files['src/lib.rs']).toContain('pub price: Uint128');
  expect(good.files['src/lib.rs']).not.toContain('Opaque stub');
});

test('reply annotations resolve the correct outcome after overrides', () => {
  const source = `contract Base {
    #instantiate() {}
    reply.success saved() {}
    reply.error saved() {}
    exec #call(addr: Addr, msg: Binary) {
      @reply.error(saved)
      exec! Wasm.#execute(addr, msg);
    }
  }
  contract Child extends Base {
    reply.success saved() { emit event(ok=true); }
  }`;
  const good = compile(source);
  expect(good.diagnostics).toEqual([]);
  expect(good.files['src/lib.rs']).toContain('id: (2) as u64');
  expect(good.files['src/lib.rs']).toContain('2u64 => reply_error_saved_impl');
  const bad = compile(source.replace('reply.error saved() {}', ''));
  expect(bad.files).toEqual({});
  expect(bad.diagnostics[0].message).toContain(
    'unresolved reply handler error.saved'
  );
});
