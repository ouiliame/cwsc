// The gallery falls back to the first scenario or the default controls on an
// invalid URL. Check links against this run before a stale link can do that.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkControls, defaults, type Scenario } from '../../../../packages/viz';

const root = resolve(import.meta.dir, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const projects = readdirSync(root).filter((dir) => existsSync(join(root, dir, 'scenario.json')));
const scenarios = new Map<string, Scenario>();
for (const project of projects) {
  const scenario: Scenario = JSON.parse(read(project + '/scenario.json'));
  assert(!scenarios.has(scenario.id), scenario.id);
  scenarios.set(scenario.id, scenario);
}

let comparisons = 0;
const index = new Set<string>();
for (const dir of ['.', ...projects]) {
  const guide = read(dir + '/README.md');
  const links = guide.matchAll(/\]\((https:\/\/cwscript\.com\/simulate\/\?[^)]+)\)/g);
  let count = 0;
  for (const [, link] of links) {
    const params = new URL(link).searchParams;
    const id = params.get('scenario') ?? '';
    const scenario = scenarios.get(id);
    assert(scenario, link);
    if (dir === '.') index.add(id);
    else assert.equal(id, JSON.parse(read(dir + '/scenario.json')).id, link);
    const block = Number(params.get('block') ?? scenario.focus ?? scenario.steps.length);
    assert(Number.isInteger(block) && block >= 1 && block <= scenario.steps.length, link);
    if (params.has('compare')) {
      const settings = ['a.', 'p.'].map((prefix) => {
        const controls = defaults(scenario);
        for (const [key, value] of params) {
          if (!key.startsWith(prefix)) continue;
          const name = key.slice(prefix.length);
          assert(Object.hasOwn(controls, name), link);
          controls[name] = Number(value);
        }
        checkControls(scenario, controls);
        return controls;
      });
      assert.notDeepEqual(settings[0], settings[1], link);
      comparisons++;
    }
    count++;
  }
  assert(count > 0, dir);
}
assert.deepEqual(index, new Set(scenarios.keys()));
console.log(index.size, 'scenario guides,', comparisons, 'comparison links');
