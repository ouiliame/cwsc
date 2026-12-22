import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { suite, test, type Suite } from './index';
import { loadSource } from './source';
import { Metrics, lcov } from './metrics';
import { buildRust } from './rust';
import { prepare, runCase, Snapshots } from './runner';

const help = `cwsc test [file|directory ...] [options]

A *.cwtest.cws contract defines zero-argument exec #test_* handlers.
Each *.cwtest.ts file exports a suite or an array of suites as its default.
Tests run locally in Bun with access to your files. Use trusted suites only.

  --filter <text>  Match a contract path or test name
  --seed <n>       Set the 32-bit random seed (default 1)
  --runs <n>       Set trials per generated case (default 32)
  --coverage       Report executable lines and both arms of each if
  --lcov           Write combined line and branch counts to coverage/lcov.info
  --profile        Count interpreter steps per handler
  --update         Record named state snapshots after a successful run
  --rust           Compare calls with generated Rust in cw-multi-test 0.20.1
                   Requires Cargo. Targets cosmwasm-std 1.5.`;

function collect(path: string, files: Set<string>) {
  if (statSync(path).isFile()) {
    if (!/\.(cws|ts)$/.test(path))
      throw Error('Expected a .cws or .ts test file, got ' + path);
    files.add(resolve(path));
    return;
  }
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (
      entry.name.startsWith('.') ||
      ['node_modules', 'target', 'build', 'dist', 'coverage'].includes(
        entry.name
      )
    )
      continue;
    if (
      entry.isDirectory() ||
      (entry.isFile() && /\.cwtest\.(cws|ts)$/.test(entry.name))
    )
      collect(join(path, entry.name), files);
  }
}

function number(value: string, flag: string, min: number) {
  const n = Number(value);
  if (!/^\d+$/.test(value) || n < min || n > 0xffff_ffff)
    throw Error(`Expected --${flag} between ${min} and 4294967295`);
  return n;
}

export async function testCommand(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      filter: { type: 'string' },
      seed: { type: 'string' },
      runs: { type: 'string' },
      coverage: { type: 'boolean' },
      lcov: { type: 'boolean' },
      profile: { type: 'boolean' },
      update: { type: 'boolean' },
      rust: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(help);
    return 0;
  }
  const seed = number(values.seed ?? '1', 'seed', 0);
  const runs = number(values.runs ?? '32', 'runs', 1);
  const filter = values.filter ?? '';
  const files = new Set<string>();
  for (const path of positionals.length ? positionals : ['.'])
    collect(path, files);
  if (!files.size) throw Error('No *.cwtest.cws or *.cwtest.ts files found');
  const plans = [];
  const snapshots = new Map<string, Snapshots>();
  for (const path of [...files].sort()) {
    const file = relative('.', path);
    const native = path.endsWith('.cws');
    const root = suite(basename(path), []);
    const sourceFile = native ? loadSource(path, root) : undefined;
    if (sourceFile) {
      for (const h of sourceFile.program.description.handlers) {
        if (h.kind !== 'exec' || !h.name.startsWith('test_')) continue;
        if (h.params.length)
          throw Error(
            file + ' requires a zero-argument test handler for #' + h.name
          );
        root.cases.push(
          test(h.name, (t) => {
            t.instantiate();
            t.execute('alice', { [h.name]: {} });
          })
        );
      }
      if (!root.cases.length)
        throw Error('Expected an exec #test_* handler in ' + file);
    }
    const exported = native
      ? root
      : (await import(pathToFileURL(path).href)).default;
    const suites: Suite[] = Array.isArray(exported) ? exported : [exported];
    const names = new Set<string>();
    if (!suites.length) throw Error('Empty test file ' + file);
    for (const suite of suites) {
      if (
        !suite?.contract ||
        !Array.isArray(suite.cases) ||
        !suite.cases.length
      )
        throw Error(file + ' must export at least one suite with cases');
      for (const item of suite.cases) {
        if (!item.name || typeof item.check !== 'function')
          throw Error('Invalid test in ' + file);
        const key = suite.contract + ' / ' + item.name;
        if (names.has(key)) throw Error('Duplicate test ' + key);
        names.add(key);
      }
      const cases = suite.cases.filter(
        (c) => suite.contract.includes(filter) || c.name.includes(filter)
      );
      if (!cases.length) continue;
      const source = sourceFile ?? loadSource(path, suite);
      const metrics = new Metrics(source, !!(values.coverage || values.lcov));
      const fixture = prepare(metrics);
      if (!snapshots.has(path))
        snapshots.set(
          path,
          new Snapshots(path + '.snap.json', !!values.update)
        );
      plans.push({
        file,
        contract: suite.contract,
        cases,
        source,
        fixture,
        snaps: snapshots.get(path)!,
      });
    }
  }
  if (!plans.length) throw Error('No tests matched ' + filter);
  console.log(
    `CWScript  |  cosmwasm-std 1.5  |  seed ${seed}` +
      (values.rust ? '  |  engine + cw-multi-test' : '  |  engine')
  );
  const binary = values.rust
    ? buildRust(plans.map((p) => p.source))
    : undefined;
  let passed = 0,
    failed = 0,
    trials = 0;
  for (const [index, plan] of plans.entries()) {
    const { file, contract, cases, fixture, snaps } = plan;
    console.log(
      '\n' + fixture.metrics.source.program.description.name + '   ' + file
    );
    for (const item of cases) {
      const result = await runCase(
        file,
        contract,
        item,
        fixture,
        { seed, runs, binary, coverage: values.coverage || values.lcov },
        snaps,
        index
      );
      trials += result.trials;
      if (result.passed) {
        passed++;
        console.log(result.text);
      } else {
        failed++;
        console.error(result.text);
      }
    }
    for (const line of fixture.metrics.report(
      !!values.coverage,
      !!values.profile
    ))
      console.log(line);
  }
  if (values.lcov) {
    mkdirSync('coverage', { recursive: true });
    writeFileSync(
      'coverage/lcov.info',
      lcov(plans.map((p) => p.fixture.metrics))
    );
    console.log('  coverage/lcov.info');
  }
  if (!failed) for (const s of snapshots.values()) s.commit();
  console.log(`\n${passed} passed   ${failed} failed   ${trials} trials`);
  return failed ? 1 : 0;
}
