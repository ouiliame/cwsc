import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { Session } from '../../compiler/src/cli/repl';

const root = resolve(import.meta.dir, '../../..');
const source = await Bun.file(
  resolve(root, 'contracts/examples/counter/src/Counter.cws')
).text();

test('expression bindings survive a failed definition and stay separate from storage', () => {
  const session = new Session(source);
  session.run('init {"count":4}');
  expect(session.run('let n: U32 = 3;')).toBe(3);
  expect(() => session.run('let broken = ;')).toThrow();
  expect(session.run(':eval n * 4')).toBe(12);
  session.run('clear');
  expect(() => session.run('n * 4')).toThrow();
  expect(session.run('query count')).toBe(4);
});

test('sender changes, failed transactions, traces and independent instances', () => {
  const session = new Session(source);
  expect(session.run('2 + 3 * 4')).toBe(14);
  expect(() => session.run('query count')).toThrow('init');
  session.run('init {"count":4}');
  session.run(':exec increment');
  expect(session.run('query count')).toBe(5);
  session.run('sender bob');
  expect(() => session.run('exec reset {"count":0}')).toThrow('Unauthorized');
  expect(session.run('trace')).toBeArray();
  expect(session.run('state')).toEqual({ count: 5, owner: 'alice' });
  session.run('init {}');
  expect(session.run('query owner')).toBe('bob');
  session.run('use contract0');
  expect(session.run('query {"count":{}}')).toBe(5);
});

test('piped input has no prompts and recovers after a rejected command', () => {
  const result = Bun.spawnSync(
    [process.execPath, resolve(root, 'packages/compiler/src/cli.ts'), 'repl'],
    {
      stdin: Buffer.from(
        'init {}\nexec decrement\nquery count\n:quit\nexec increment\n'
      ),
    }
  );
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).toContain('CountIsZeroError');
  const lines = result.stdout
    .toString()
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x));
  expect(lines).toHaveLength(2);
  expect(lines[1]).toBe(0);
});
