// Each case owns its stream. Filtering/reordering cases cannot change a draw.
export function stream(seed: number) {
  return (size: number) => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let x = Math.imul(seed ^ (seed >>> 15), seed | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return Math.floor((((x ^ (x >>> 14)) >>> 0) / 2 ** 32) * size);
  };
}

export type Draw = ReturnType<typeof stream>;
export interface Generator<T> {
  sample(draw: Draw): T;
  shrink(value: T): Iterable<T>;
}

function int(min = 0, max = 0xffff_ffff): Generator<number> {
  if (
    !Number.isSafeInteger(min) ||
    !Number.isSafeInteger(max) ||
    min > max ||
    max - min >= 2 ** 32
  )
    throw Error('Expected a range of 1 to 2^32 safe integers');
  const target = Math.min(max, Math.max(min, 0));
  return {
    sample(draw) {
      // Bias toward edges, especially zero and the two adjacent values.
      const edges = [
        min,
        max,
        target,
        Math.min(min + 1, max),
        Math.max(max - 1, min),
      ];
      return draw(4) ? min + draw(max - min + 1) : edges[draw(edges.length)];
    },
    *shrink(value) {
      for (let delta = value - target; delta; delta = Math.trunc(delta / 2))
        yield value - delta;
    },
  };
}

function pick<const T>(choices: readonly T[]): Generator<T> {
  if (!choices.length) throw Error('Expected at least one choice');
  return {
    sample: (draw) => choices[draw(choices.length)],
    *shrink(value) {
      for (let i = 0; i < choices.indexOf(value); i++) yield choices[i];
    },
  };
}

function list<T>(item: Generator<T>, max = 32, min = 0): Generator<T[]> {
  if (min < 0 || max > 65536) throw Error('Expected a length from 0 to 65536');
  const length = int(min, max);
  return {
    sample: (draw) =>
      Array.from({ length: length.sample(draw) }, () => item.sample(draw)),
    *shrink(items) {
      // Remove whole chunks before shrinking individual messages. Include
      // prefixes and suffixes even when the last chunk would be short.
      for (let size = items.length - min; size; size = Math.floor(size / 2)) {
        for (let i = 0; i <= items.length - size; i += size)
          yield items.slice(0, i).concat(items.slice(i + size));
        if (items.length % size) yield items.slice(0, -size);
      }
      for (let i = 0; i < items.length; i++)
        for (const smaller of item.shrink(items[i])) {
          const result = items.slice();
          result[i] = smaller;
          yield result;
        }
    },
  };
}

function record<T extends object>(shape: {
  [K in keyof T]: Generator<T[K]>;
}): Generator<T> {
  const keys = Object.keys(shape) as (keyof T)[];
  return {
    sample: (draw) =>
      Object.fromEntries(keys.map((k) => [k, shape[k].sample(draw)])) as T,
    *shrink(value) {
      for (const k of keys)
        for (const smaller of shape[k].shrink(value[k]))
          yield { ...value, [k]: smaller };
    },
  };
}

export const gen = { int, pick, list, record };

// Mutate a supplied byte corpus as well as exploring fresh buffers.
export function bytes(
  corpus: readonly number[][],
  max: number
): Generator<number[]> {
  const byte = int(0, 255);
  const fresh = list(byte, max);
  if (
    corpus.some(
      (a) =>
        a.length > max ||
        a.some((b) => !Number.isInteger(b) || b < 0 || b > 255)
    )
  )
    throw Error('Invalid fuzz corpus');
  return {
    sample(draw) {
      if (!corpus.length || !draw(4)) return fresh.sample(draw);
      const input = corpus[draw(corpus.length)].slice();
      for (let mutations = 1 + draw(4); mutations; --mutations) {
        const i = draw(input.length || 1);
        switch (draw(4)) {
          case 0:
            if (input.length) input[i] ^= 1 << draw(8);
            break;
          case 1:
            if (input.length < max) input.splice(i, 0, byte.sample(draw));
            break;
          case 2:
            input.splice(i, 1);
            break;
          case 3:
            if (input.length) input[i] = byte.sample(draw);
            break;
        }
      }
      return input;
    },
    shrink: fresh.shrink,
  };
}
