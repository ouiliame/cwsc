import { test, expect } from 'bun:test';
import { lint, rules, type Rule } from '..';

const pairs: Record<Rule, [string, string]> = {
  'unchecked-address': [
    'let a = Addr.unchecked(name);',
    'let a = Addr.validate!(name);',
  ],
  'discarded-comparison': [
    '$info.sender == $state.owner;',
    'if $info.sender != $state.owner { fail! "Denied"; }',
  ],
  'zero-divisor': ['let n = amount / (0_0);', 'let n = amount / 10;'],
  'unbounded-scan': [
    'let page = $state.items.prefix(id).range(None);',
    'let page = $state.items.prefix(id).range(None, 20);',
  ],
};
function check(body: string) {
  return lint('contract C { exec #set() {\n  ' + body + '\n} }');
}
for (const code of Object.keys(rules) as Rule[]) {
  test(code, () => {
    const [bad, good] = pairs[code];
    expect(check(bad)).toMatchObject([{ code, line: 2, severity: 'warning' }]);
    expect(check(good)).toEqual([]);
    expect(check('// ' + bad)).toEqual([]);
    expect(check("let text = '" + bad + "';")).toEqual([]);
    expect(
      Bun.file(import.meta.dir + '/../rules/' + code + '.md').size
    ).toBeGreaterThan(250);
  });
}
test('only statements discard comparisons, and only state scans need pages', () => {
  expect(
    check('let yes = a == b; let p = list.keys(); let q = $state.m.keys(limit=12);')
  ).toEqual([]);
  expect(check('x %= 0; $state.n /= (0); let b = 5 % 0;')).toHaveLength(3);
  expect(check('let page = $state.m.values(limit=None);')).toMatchObject([
    { code: 'unbounded-scan' },
  ]);
  expect(check('let n = ;')).toMatchObject([{ severity: 'error' }]);
});
