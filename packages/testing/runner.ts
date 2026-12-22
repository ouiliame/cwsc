import { deepStrictEqual } from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { basename } from 'node:path';
import { Chain } from '../engine';
import type { Scenario } from './index';
import { Trial, formatTrace, type Snapshot } from './context';
import { stream } from './generators';
import { Mismatch, replay } from './rust';
import type { Metrics } from './metrics';

function shellArg(value: string) {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

export class Snapshots {
  private expected: Record<string, Snapshot>;
  private pending = new Map<string, Snapshot>();
  private seen = new Set<string>();
  constructor(
    private path: string,
    private update: boolean
  ) {
    this.expected = existsSync(path)
      ? JSON.parse(readFileSync(path, 'utf8'))
      : {};
  }

  match(
    contract: string,
    scenario: Scenario,
    name: string,
    snapshot: Snapshot
  ) {
    if (scenario.input)
      throw Error(
        'Named snapshots require a fixed test. Generated cases can compare t.snapshot() directly.'
      );
    const key = [contract, scenario.name, name].join(' / ');
    if (this.seen.has(key)) throw Error('Duplicate snapshot ' + key);
    this.seen.add(key);
    if (this.update) this.pending.set(key, snapshot);
    else {
      if (!Object.hasOwn(this.expected, key))
        throw Error('Missing snapshot ' + key + '. Use --update to record it.');
      deepStrictEqual(snapshot, this.expected[key]);
    }
  }
  commit() {
    if (!this.pending.size) return;
    const next = { ...this.expected, ...Object.fromEntries(this.pending) };
    const temp = this.path + '.' + process.pid + '.tmp';
    writeFileSync(temp, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' });
    renameSync(temp, this.path);
  }
}

type Failure = { error: Error; signature: string; trace: string };
export type Settings = {
  seed: number;
  runs: number;
  binary?: string;
  coverage?: boolean;
};

export function prepare(metrics: Metrics) {
  const chain = new Chain();
  const id = chain.storeCode(metrics.code);
  const initial = chain.snapshot();
  return { chain, id, initial, metrics };
}

export async function runCase(
  file: string,
  contract: string,
  scenario: Scenario,
  fixture: ReturnType<typeof prepare>,
  settings: Settings,
  snapshots: Snapshots,
  index: number
) {
  const { chain, id, initial, metrics } = fixture;
  const draw = stream(settings.seed);
  const count = scenario.input ? settings.runs : 1;
  async function attempt(
    input: unknown,
    primary: boolean
  ): Promise<Failure | undefined> {
    // The saved revision holds the parsed program, before funding or deployment.
    chain.restore(initial);
    const trial = new Trial(
      chain,
      id,
      metrics,
      primary,
      !!settings.binary,
      (key, value) => snapshots.match(contract, scenario, key, value)
    );
    try {
      try {
        await scenario.check(trial, structuredClone(input));
        if (!trial.calls.length) throw Error('The test made no contract calls');
      } finally {
        if (settings.binary && trial.calls.length)
          replay(settings.binary, index, trial);
      }
      return undefined;
    } catch (cause) {
      const error = cause instanceof Error ? cause : Error(String(cause));
      const frame = error.stack
        ?.split('\n')
        .find((s) => s.includes(basename(file) + ':'))
        ?.trim();
      const mismatch = error instanceof Mismatch ? error : undefined;
      const call = mismatch
        ? trial.calls[mismatch.position - 1].call
        : undefined;
      const signature =
        mismatch && call
          ? ['rust', mismatch.field, call.kind, Object.keys(call.msg)[0]].join(
              ':'
            )
          : error.name +
            ':' +
            frame +
            ':' +
            (error.name === 'AssertionError' ? '' : error.message);
      return {
        error,
        signature,
        trace: formatTrace(trial, mismatch?.position),
      };
    }
  }

  for (let run = 1; run <= count; run++) {
    const input = scenario.input?.sample(draw);
    let failure = await attempt(input, true);
    if (!failure) continue;
    let minimal = input;
    let shrinks = 0,
      tries = 0;
    if (scenario.input) {
      // A different failure (for example a missing setup message) is not
      // evidence that we reduced the original counterexample.
      search: while (tries < 512) {
        for (const smaller of scenario.input.shrink(minimal)) {
          if (++tries > 512) break search;
          const candidate = await attempt(smaller, false);
          if (candidate?.signature !== failure.signature) continue;
          failure = candidate;
          minimal = smaller;
          shrinks++;
          continue search;
        }
        break;
      }
    }
    const details = [`FAIL  ${scenario.name}`];
    if (scenario.input)
      details.push(
        `  seed ${settings.seed}  trial ${run}  shrinks ${shrinks}`,
        '  initial input   ' + JSON.stringify(input),
        '  reduced input   ' + JSON.stringify(minimal),
        `  replay   cwsc test ${shellArg(file)} --filter ${shellArg(scenario.name)} --seed ${settings.seed} --runs ${run}${settings.binary ? ' --rust' : ''}${settings.coverage ? ' --coverage' : ''}`
      );
    const frame = failure.error.stack
      ?.split('\n')
      .find((s) => s.includes(basename(file) + ':'));
    if (frame) details.push(frame.trim().replace(process.cwd() + '/', ''));
    details.push(failure.error.message, failure.trace);
    return { passed: false, trials: run, text: details.join('\n') };
  }
  return {
    passed: true,
    trials: count,
    text:
      `PASS  ${scenario.name}` +
      (scenario.input ? `  (${scenario.kind}, ${count} trials)` : ''),
  };
}
