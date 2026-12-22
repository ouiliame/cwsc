import { test, expect } from 'bun:test';
import { resolve } from 'node:path';
import { Chain } from '../../engine';
import { load } from '../catalog';
import { anchorMarket, anchorBid, anchor } from './anchor';
import { redBank, mars } from './mars';
import { settings } from './experiment';

const root = resolve(import.meta.dir, '../../..');
const port = (path: string) => load(root, resolve(root, 'contracts/ports/' + path + '.json'));
const market = port('anchor/scenario'),
  bids = port('anchor/bid.scenario'),
  credit = port('credit/scenario');

test('The reserve pays the lesser of the gap and the distributable balance', () => {
  const chain = new Chain(),
    book = anchorMarket(chain, market);
  for (const loan of [100000, 200000, 300000, 400000, 500000, 600000]) {
    const r = book.interest({ loan });
    expect(r.target).toBe('8000');
    expect(Number(r.gain)).toBe(Number(r.sent) + Number(r.earned));
    expect(Number(r.borrowed)).toBe(loan);
  }
  for (const funding of [0, 500, 10000, 20000, 32000, 32500, 33000, 40000, 0]) {
    const r = book.interest({ funding });
    expect(r.earned).toBe('1500');
    expect(Number(r.sent)).toBe(Math.min(6500, funding / 5));
    expect(Number(r.missing)).toBe(6500 - Number(r.sent));
    expect(Number(r.after)).toBe(funding - Number(r.sent));
    const state = chain.query('contract5', { epoch_state: {} }).data;
    expect(state.prev_interest_buffer).toBe(r.after);
    expect(state.prev_exchange_rate).toBe(r.rate);
    expect(Number(r.rate)).toBe(1 + Number(r.gain) / 2000000);
  }
}, 60000);

test('The same aUST balance burns independently on adjacent blocks', () => {
  const chain = new Chain(),
    book = anchorMarket(chain, market);
  for (let amount = 100000; amount <= 1000000; amount += 50000) {
    const r = book.redeem(amount);
    expect(r.minted).toBe(String(amount));
    for (const b of [r.before, r.after]) {
      expect(b.burned).toBe(r.minted);
      expect(b.left).toBe('0');
    }
    expect(Number(r.before.height) + 1).toBe(Number(r.after.height));
    expect(Number(r.after.payout)).toBeGreaterThan(Number(r.before.payout));
    const balance = chain.accounts.find((a) => a.address === 'alice')!.balances[0].amount;
    expect(Number(balance)).toBe(1000000 - amount + Number(r.after.payout));
  }
}, 60000);

test('An unsafe unlock preserves custody and the borrowing limit', () => {
  const book = anchorMarket(new Chain(), market);
  for (const price of [6, 10, 11, 12, 16]) {
    for (const units of [1000, 16000, 17000, 20000, 50000]) {
      const r = book.release(price, units);
      expect(r.ok).toBe(Number(r.proposed) >= Number(r.owed));
      expect(r.limit).toBe(r.ok ? r.proposed : r.initial);
      expect(Number(r.after) + Number(r.wallet)).toBe(Number(r.before));
      expect(Number(r.wallet)).toBe(r.ok ? units : 0);
    }
  }
}, 60000);

test('The final bid price exceeds escrow and rolls the token send back', () => {
  const chain = new Chain(),
    panel = anchorBid(chain, bids)['anchor-bid'];
  for (const sale of [6, 8, 10, 15, 16, 8]) {
    const r = panel.run({ sale });
    const n = (name: string) => Number(r.rows.find((row) => row[0] === name)![1].replaceAll(',', ''));
    const tx = chain.transactions.at(-1)!;
    expect(tx.ok).toBe(sale < 16);
    expect(n('Bid left (uusd)') + n('Repayment (uusd)') + n('Fee (uusd)')).toBe(600000);
    expect(n('Units in custody')).toBe(tx.ok ? 0 : 42090);
    expect(n('Bidder’s units')).toBe(tx.ok ? 42090 : 0);
    expect(n('Cost (uusd)')).toBe(Math.floor((42090 * sale * 95) / 100));
    if (!tx.ok) expect(tx.events).toHaveLength(0);
  }
}, 60000);

test('Red Bank accepts equality, then rejects one unit more without crediting the manager', () => {
  const bank = redBank(new Chain(), credit);
  for (const n of [1000, 1500, 6000, 7000]) expect(bank.open(n).cash).toBe(n);
  for (const n of [1, 100, 999, 1000, 1001, 1100, 3000, 1000]) {
    const r = bank.borrow(n);
    expect(r.ok).toBe(n <= 1000);
    expect(Number(r.credited)).toBe(r.ok ? n : 0);
    expect(Number(r.debt)).toBe(6000 + Number(r.credited));
    expect(r.cash + r.bank + Number(r.credited)).toBe(12000);
  }
}, 60000);

test('Debt must exceed the threshold, including after interest accrues', () => {
  const bank = redBank(new Chain(), credit);
  for (const price of ['6', '7', '7.5', '7.6', '8', '10']) {
    for (const seconds of [0, 2628000, 15768000, 31536000]) {
      const r = bank.liquidate(price, seconds, 6500, false);
      expect(r.ok).toBe(Number(r.debt) > Number(r.threshold));
      expect(Number(r.factor)).toBeCloseTo(Number(r.threshold) / Number(r.debt), 12);
      if (!r.ok) {
        expect(r.before).toBe(r.wallet);
        expect(r.owed).toBe(r.debt);
      }
    }
  }
}, 60000);

test('Red Bank refunds unused funds and issues shares before Bob withdraws', () => {
  const bank = redBank(new Chain(), credit);
  for (const sent of [1, 6, 7, 500, 2500, 5492, 5493, 5494, 6500, 7000]) {
    const r = bank.liquidate('7', 15768000, sent, true);
    expect(r.debt).toBe('6132');
    expect(r.ok).toBe(sent >= 7);
    expect(Number(r.paid)).toBe(r.ok ? Math.min(5493, sent) : 0);
    expect(Number(r.refund)).toBe(Math.max(0, sent - 5493));
    expect(Number(r.paid) + r.wallet).toBe(r.before);
    expect(Number(r.seized) + Number(r.backing)).toBe(1000);
    expect(r.coins + Number(r.fee)).toBe(Number(r.seized));
    expect(String(r.coins)).toBe(r.claim);
    expect(r.remaining).toBe('0');
  }
}, 60000);

test('All nine panels expose the same data shape at both ends of each range', () => {
  const panels = {
    ...anchor(new Chain(), market),
    ...anchorBid(new Chain(), bids),
    ...mars(new Chain(), credit),
  };
  expect(Object.keys(panels)).toHaveLength(9);
  for (const panel of Object.values(panels)) {
    const original = panel.run(settings(panel));
    for (const [key, c] of Object.entries(panel.controls)) {
      expect(settings(panel, { [key]: c.max + 1 })).toEqual(settings(panel));
      for (const n of [c.min, c.max]) {
        const p = panel.run(settings(panel, { [key]: n }));
        expect(p.rows.length).toBe(original.rows.length);
        expect(p.svg).not.toMatch(/NaN|undefined|Infinity/);
        expect(p.svg).toContain(p.description);
        expect(p.svg).toContain('data-journey');
        expect(p.rows.every((row) => row.length === p.head.length)).toBeTrue();
      }
    }
  }
}, 60000);
