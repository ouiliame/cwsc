import { bytes, gen, type Generator } from './generators';
import type { Context } from './context';
export { gen, type Generator, type Draw } from './generators';
export type { Context, Snapshot } from './context';

type Check<T> = (t: Context, input: T) => void | Promise<void>;
export type Scenario = {
  name: string;
  kind: 'test' | 'property' | 'fuzz' | 'invariant';
  input?: Generator<unknown>;
  check: Check<unknown>;
};
export type Suite = {
  contract: string;
  cases: Scenario[];
  imports: Record<string, string>;
};

export function suite(
  contract: string,
  cases: Scenario[],
  imports: Record<string, string> = {}
): Suite {
  return { contract, cases, imports };
}

export function test(
  name: string,
  check: (t: Context) => void | Promise<void>
): Scenario {
  return { name, kind: 'test', check };
}

export function property<T>(
  name: string,
  input: Generator<T>,
  check: Check<T>
): Scenario {
  return { name, kind: 'property', input, check: (t, x) => check(t, x as T) };
}

export function fuzz(
  name: string,
  check: Check<number[]>,
  options: { corpus?: number[][]; maxBytes?: number } = {}
): Scenario {
  return {
    ...property(
      name,
      bytes(options.corpus ?? [], options.maxBytes ?? 64),
      check
    ),
    kind: 'fuzz',
  };
}

export function invariant<T, Model>(
  name: string,
  message: Generator<T>,
  spec: {
    setup(t: Context): Model | Promise<Model>;
    step(t: Context, model: Model, message: T): void | Promise<void>;
    check(t: Context, model: Model): void | Promise<void>;
    maxSteps?: number;
  }
): Scenario {
  const sequence = gen.list(message, spec.maxSteps ?? 20, 1);
  return {
    ...property(name, sequence, async (t, messages) => {
      const model = await spec.setup(t);
      await spec.check(t, model);
      for (const msg of messages) {
        await spec.step(t, model, msg);
        await spec.check(t, model);
      }
    }),
    kind: 'invariant',
  };
}
