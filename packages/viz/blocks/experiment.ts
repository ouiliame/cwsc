import { Recorder, type Bundle, type Engine, type Controls } from '../index';
import type { Result } from '../../engine/api';
import { sheet, slab, type Point } from './grid';

export type Control = {
  label: string;
  min: number;
  max: number;
  value: number;
  step: number;
  options?: string[];
  unit?: string;
};
export type Panel = {
  title: string;
  controls: Record<string, Control>;
  run: (values: Controls) => Picture;
};
export type Picture = {
  svg: string;
  description: string;
  head: string[];
  rows: string[][];
};
export function range(label: string, min: number, max: number, value: number, step = 1, unit = '') {
  return { label, min, max, value, step, unit };
}
export function choose(label: string, options: string[], value = 0) {
  return { ...range(label, 0, options.length - 1, value), options };
}
export function settings(panel: Panel, values: Controls = {}) {
  return Object.fromEntries(
    Object.entries(panel.controls).map(([key, c]) => {
      const n = values[key];
      const valid = Number.isSafeInteger(n) && n >= c.min && n <= c.max && (n - c.min) % c.step === 0;
      return [key, valid ? n : c.value];
    }),
  );
}
export function picture(
  title: string,
  height: number,
  description: string,
  body: string,
  rows: (string | number)[][],
  head = ['Record', 'Value'],
): Picture {
  return {
    svg: sheet(height, title, description, body),
    description,
    head,
    rows: rows.map((row) => row.map(String)),
  };
}
export function checked<T extends Result>(tx: T) {
  if (!tx.ok) throw Error(tx.error);
  return tx;
}
export function query(chain: Engine, address: string, msg: object) {
  return checked(chain.query(address, msg)).data;
}
export function balance(chain: Engine, address: string, denom: string) {
  return Number(
    chain.accounts.find((a) => a.address === address)?.balances.find((c) => c.denom === denom)?.amount ??
      0,
  );
}
export function setup(chain: Engine, bundle: Bundle, length: number) {
  const scenario = { ...bundle.scenario, metrics: {}, steps: bundle.scenario.steps.slice(0, length) };
  const { frames } = new Recorder(chain, { ...bundle, scenario }).run();
  for (const frame of frames) checked(frame.tx);
  return chain.snapshot();
}
export const fmt = (n: number | string) => BigInt(n).toLocaleString('en-US');
export function journey(points: Point[], body = slab(11, 4, 0, 'hot')) {
  return `<g opacity="0" data-journey="${points.join(' ')}">${body}</g>`;
}
