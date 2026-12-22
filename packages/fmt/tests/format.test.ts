import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { CharStreams } from 'antlr4ts';
import { CWScriptLexer as L } from '../../compiler/src/grammar/CWScriptLexer';
import { format } from '..';

function tokens(text: string) {
  return new L(CharStreams.fromString(text))
    .getAllTokens()
    .filter((t) => t.type !== L.WS)
    .map((t) => [t.type, t.text]);
}

test('blocks, operators, arrays, closures and named arguments', () => {
  const src =
    'contract C{state{n:U32}exec #set(n:U32?){$state.n=n??0;let a=[1,2].map(| x | x+1);emit E(n = n);}}';
  const expected = `contract C {
  state {
    n: U32
  }
  exec #set(n: U32?) {
    $state.n = n ?? 0;
    let a = [1, 2].map(|x| x + 1);
    emit E(n=n);
  }
}
`;
  expect(format(src)).toBe(expected);
  expect(format(expected)).toBe(expected);
});

test('hidden comments, doc terminators, literal braces and non-BMP text survive', () => {
  for (const eol of ['\n', '\r\n']) {
    const text = [
      '/// Sample 🚲',
      'contract C{',
      '/* {',
      '    keep } */',
      'exec #call(){let s="a // {b}"; // }',
      '}',
      '}',
    ].join(eol);
    const next = format(text, { insertSpaces: false });
    expect(tokens(next)).toEqual(tokens(text));
    expect(next).toContain(eol + '\t\tlet s = "a // {b}"; // }' + eol);
    expect(format(next, { insertSpaces: false })).toBe(next);
  }
  expect(() => format('contract C {')).toThrow('SyntaxError');
  expect(format('// end  ')).toBe('// end  \n');
});

// Include incoming ports and fixtures automatically, even in a source archive.
function* sources(root: string): Generator<string> {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const file = resolve(root, entry.name);
    if (entry.isDirectory()) {
      if (
        !entry.name.startsWith('.') &&
        !['node_modules', 'build', 'dist', 'target', 'generated', 'coverage'].includes(
          entry.name
        )
      )
        yield* sources(file);
    } else if (entry.name.endsWith('.cws')) {
      // Several web examples are symlinks. Bun.Glob skips them by default.
      yield file;
    }
  }
}
test('all repository contracts reach a fixed point with identical lexer tokens', async () => {
  const root = resolve(import.meta.dir, '../../..');
  let count = 0;
  for (const file of sources(root)) {
    const src = await Bun.file(resolve(root, file)).text();
    try {
      const next = format(src);
      expect(format(next)).toBe(next);
      expect(tokens(next)).toEqual(tokens(src));
    } catch (error) {
      throw Error(file + ': ' + error);
    }
    count++;
  }
  console.log('Checked ' + count + ' CWScript sources');
  expect(count).toBeGreaterThan(100);
}, 180000);
