// Fundstrat, March 18, 2022, pp. 10–11. Inputs in billions, annual flows in millions.
export const controls = {
  deposits: { label: 'Deposits', value: 10.5, min: 6, max: 20, step: 0.1, unit: ' billion UST' },
  loans: { label: 'Borrow demand', value: 2.7, min: 0, max: 6, step: 0.1, unit: ' billion UST' },
  staking: { label: 'Staking yield', value: 6.6, min: 0, max: 20, step: 0.1, unit: '%' },
  target: { label: 'Target deposit rate', value: 19.5, min: 0, max: 30, step: 0.1, unit: '%' },
};
export const opening = 423;
export const horizon = 180;
export type Inputs = Record<keyof typeof controls, number>;
export const names = Object.keys(controls) as (keyof Inputs)[];
export const initial = Object.fromEntries(names.map((key) => [key, controls[key].value])) as Inputs;
const amount = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });

export function model({ deposits, loans, staking, target }: Inputs) {
  const collateral = loans * 2;
  const interest = loans * 11.9 * 10;
  const rewards = collateral * staking * 10;
  const cost = deposits * target * 10;
  // Round away floating point noise at break-even. With these slider increments
  // every annual flow is a multiple of 0.1 million UST.
  const change = Math.round((interest + rewards - cost) * 10) / 10;
  const balance = (days: number) => Math.max(0, opening + (days * change) / 365);
  const end = balance(horizon);
  const limit = change < 0 ? (opening * 365) / -change : Infinity;
  const last = Math.min(horizon, limit);
  const top = Math.ceil(Math.max(opening, end) / 100) * 100;
  const x = (last / horizon) * 360;
  const y = (value: number) => (1 - value / top) * 130;
  const path = 'M0 ' + y(opening) + ' L' + x + ' ' + y(end) + ' H360';
  const daily = Math.abs(change / 365);
  const draw = daily < 0.01 ? amount(daily * 1_000_000) + ' UST' : amount(daily) + ' million UST';
  const summary =
    change < 0
      ? 'The reserve covers ' +
        draw +
        ' per day until it runs out on day ' +
        Math.ceil(limit).toLocaleString('en-US') +
        '.'
      : change === 0
        ? 'Income covers the target exactly. The reserve stays at 423 million UST.'
        : 'The reserve grows by ' + draw + ' per day.';
  const values = {
    interest: amount(interest),
    rewards: amount(rewards),
    cost: amount(cost),
    change: (change > 0 ? '+' : '') + amount(change),
    top: amount(top),
    collateral: amount(collateral),
    end: amount(end),
    summary,
  };
  return { values, path, x, y: y(end), end, change, limit };
}
