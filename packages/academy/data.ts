export type Json =
  string | number | boolean | null | Json[] | { [key: string]: Json };
export type Coin = { denom: string; amount: string };
type Call = { sender: string; msg: Record<string, Json>; funds?: Coin[] };

type Event = { type: string; attributes: Record<string, string> };
export type Step =
  | (Call & { instantiate: string; expect: { address: string } })
  | (Call & {
      execute: string;
      expect: { ok: true; event?: Event } | { error: string };
    })
  | { query: string; msg: Record<string, Json>; expect: { data: Json } }
  | { balance: string; denom: string; expect: { amount: string } };

export type Checks = { accounts?: Record<string, Coin[]>; steps: Step[] };

export type Lesson = {
  id: string;
  title: string;
  mdx: string;
  starter: string;
  solution: string;
  companions: Record<string, string>;
  checks: Checks;
};

export type Chapter = { title: string; lessons: Lesson[] };

// Keep the complete solution once. Only the intended edit differs in the starter.
export function exercises<T extends Record<string, unknown>>(cases: T) {
  return (
    id: keyof T & string,
    title: string,
    solution: string,
    correct: string,
    initial: string,
    companions: Lesson['companions'] = {}
  ): Lesson => {
    const parts = solution.split(correct);
    if (parts.length !== 2 || initial === correct) {
      throw new Error(`Expected one distinct edit in ${id}`);
    }
    return {
      id,
      title,
      mdx: `lessons/${id}.mdx`,
      starter: parts.join(initial),
      solution,
      companions,
      checks: cases[id] as Checks,
    };
  };
}
