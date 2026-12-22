import { test, expect } from "bun:test";
import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { lessons, type Lesson } from "./index";
import { Chain } from "@cwscript/engine";

function replay(lesson: Lesson, source: string) {
  const chain = new Chain();
  const { accounts = {}, steps } = lesson.checks;
  for (const [name, coins] of Object.entries(accounts)) chain.account(name, coins);
  const codes = new Map<string, number>();
  for (const [name, code] of Object.entries({ main: source, ...lesson.companions })) {
    codes.set(name, chain.storeCode(code));
  }
  for (const [i, s] of steps.entries()) {
    const at = lesson.id + " step " + (i + 1);
    if ('instantiate' in s) {
      const r = chain.instantiate(s.sender, codes.get(s.instantiate)!, s.msg, { funds: s.funds ?? [] });
      ok(r.ok, at + " " + r.error);
      equal(r.address, s.expect.address, at);
    } else if ('execute' in s) {
      const r = chain.execute(s.sender, s.execute, s.msg, s.funds ?? []);
      const e = s.expect;
      equal(r.ok, 'ok' in e, at);
      if ('error' in e) equal(r.error, e.error, at);
      if ('event' in e && e.event) {
        const event = e.event;
        const matches = r.events.filter(actual => actual.type === event.type);
        equal(matches.length, 1, at);
        for (const [key, value] of Object.entries(event.attributes)) {
          ok(matches[0].attributes.some(a => a.key === key && a.value === value), at);
        }
      }
    } else if ('query' in s) {
      const r = chain.query(s.query, s.msg);
      ok(r.ok, at + " " + r.error);
      deepStrictEqual(JSON.parse(JSON.stringify(r.data)), s.expect.data, at);
    } else {
      equal(chain.balance(s.balance, s.denom), s.expect.amount, at);
    }
  }
}

for (const lesson of lessons) {
  test(lesson.id, () => {
    replay(lesson, lesson.solution);
    expect(() => replay(lesson, lesson.starter)).toThrow(/step [0-9]+/);
  });
}
