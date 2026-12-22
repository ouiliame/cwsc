import { readFileSync, realpathSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve, join, sep } from 'node:path';
import { defaults, checkControls, type Scenario, type Bundle } from './index';

export function load(root: string, file: string): Bundle {
  const scenario: Scenario = JSON.parse(readFileSync(file, 'utf8'));
  const { id, steps, sources, wasm, metrics = {}, amm, lending, votes, focus } = scenario;
  if (
    typeof id !== 'string' ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) ||
    !scenario.title ||
    !scenario.description ||
    !steps?.length ||
    !sources?.length ||
    (wasm && wasm.length !== sources.length)
  )
    throw Error('Missing scenario fields in ' + file);
  checkControls(scenario, defaults(scenario));
  if (focus !== undefined && (!Number.isInteger(focus) || focus < 1 || focus > steps.length))
    throw Error('Invalid focus in ' + id);
  for (const step of steps) {
    if (
      !step.label ||
      !Object.hasOwn(scenario.actors, step.sender) ||
      ('code' in step
        ? !sources[step.code - 1] || !step.msg
        : !step.address || (!step.msg && !step.funds))
    )
      throw Error('Invalid step in ' + id + ': ' + step.label);
  }
  if (
    (scenario.view === 'amm' && !amm) ||
    (scenario.view === 'votes' && !votes) ||
    (scenario.view === 'lending' && !lending)
  )
    throw Error('Missing view configuration in ' + id);
  if (lending && !Number.isFinite(lending.line)) throw Error('Invalid liquidation line in ' + id);
  const names = [
    ...(amm ? [amm.x, amm.y] : []),
    ...Object.values(lending?.accounts ?? {}),
    ...Object.values(votes?.choices ?? {}),
  ];
  for (const name of names)
    if (!Object.hasOwn(metrics, name)) throw Error('Missing metric ' + name + ' in ' + id);
  const read = (path: string) => {
    const abs = realpathSync(path);
    if (
      !abs.endsWith('.cws') ||
      !['contracts', 'packages/viz'].some((p) => abs.startsWith(resolve(root, p) + sep))
    )
      throw Error('Expected CWScript inside contracts or packages/viz');
    return readFileSync(abs, 'utf8');
  };
  const programs = sources.map((path) => {
    if (path.startsWith('/') || path.includes('\\'))
      throw Error('Use relative source paths in ' + id);
    const source = resolve(dirname(file), path);
    const raw = read(source);
    if (wasm) return raw;
    return raw.replace(
      /^import\s*\{[^}\n]+\}\s*from\s*["'](\..+?\.cws)["'];?\s*$/gm,
      (_, relative) => read(resolve(dirname(source), relative)) + '\n'
    );
  });
  return { scenario, sources: programs };
}

export function catalog(root: string) {
  const entries = new Map<string, Bundle>();
  function visit(dir: string) {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name);
      if (entry.isDirectory() && !/^(?:\.|node_modules$|target$|build$|dist$)/.test(entry.name))
        visit(file);
      if (!entry.isFile() || !/(^|\.)scenario\.json$/.test(entry.name)) continue;
      const bundle = load(root, file);
      const id = bundle.scenario.id;
      if (entries.has(id)) throw Error('Duplicate scenario ' + id);
      entries.set(id, bundle);
    }
  }
  visit(resolve(root, 'packages/viz/scenarios'));
  visit(resolve(root, 'contracts/ports'));
  const order = ['terraswap', 'atomic-swap', 'cw20', 'counter', 'loans', 'ballot'];
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  return [...entries.values()].sort(
    (a, b) =>
      rank(a.scenario.id) - rank(b.scenario.id) || a.scenario.title.localeCompare(b.scenario.title)
  );
}
