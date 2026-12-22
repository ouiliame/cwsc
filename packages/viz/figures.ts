import { sequence, storage, transfers, type Scenario, type Run, type View } from './index';

export type Column = (string | null)[];
type Cell = number | string | null | undefined;
export type Figure = {
  title: string;
  html: string;
  note: string;
  headers: string[];
  rows: Cell[][];
};
export const escape = (s: unknown) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
export function number(n: Cell) {
  if (n == null) return '·';
  return /^-?\d+$/.test(String(n)) ? BigInt(n).toLocaleString('en-US') : String(n);
}
const compact = (n: number) =>
  n.toLocaleString('en-US', { notation: 'compact', maximumSignificantDigits: 3 });
const orange = 'var(--orange)',
  ink = 'var(--ink)',
  dim = 'var(--dim)',
  grid = 'var(--cws-line)',
  paper = 'var(--paper)';
const line = (x: number, y: number, X: number, Y: number, color = grid, width = 1, dash = '') =>
  `<path d="M${x} ${y}L${X} ${Y}" stroke="${color}" stroke-width="${width}" stroke-dasharray="${dash || 'none'}"/>`;
const box = (x: number, y: number, w: number, h: number, color = orange) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}"/>`;
const text = (x: number, y: number, v: Cell, anchor = 'start', color = dim, size = 12) =>
  `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" text-anchor="${anchor}">${escape(v)}</text>`;
const short = (s: string, len: number) => (s.length > len ? s.slice(0, len - 1) + '…' : s);
const svg = (w: number, h: number, body: string) =>
  `<svg class="cv-plot" aria-hidden="true" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const stat = (key: string, n: Cell) => `<span>${escape(key)}<b>${escape(number(n))}</b></span>`;
const stats = (...cells: string[]) => `<div class="cv-stats">${cells.join('')}</div>`;
const blank = (note: string) => `<div class="cv-blank">${escape(note)}</div>`;
function marker(x: number, y: number, active: boolean) {
  return active
    ? box(x - 8, y - 8, 16, 16, paper) + box(x - 5, y - 5, 10, 10)
    : box(x - 4, y - 4, 8, 8, ink) + box(x - 2, y - 2, 4, 4, paper);
}
function axes(w: number, h: number, lo: number, hi: number, steps = 4) {
  const l = 60,
    r = w - 28,
    t = 24,
    b = h - 32;
  const y = (v: number) => b - ((v - lo) / (hi - lo)) * (b - t);
  const x = (v: number) => l + v * (r - l);
  let body = '';
  for (let i = 0; i <= steps; i++) {
    const n = i === steps ? hi : lo + ((hi - lo) * i) / steps;
    body += line(l, y(n), r, y(n)) + text(l - 10, y(n) + 4, compact(n), 'end');
  }
  for (let i = 0; i <= 8; i++) body += line(x(i / 8), t, x(i / 8), b, grid, 1, i % 2 ? '2 5' : '');
  return { l, r, t, b, x, y, body };
}
function chart(
  run: Run,
  pos: number,
  w: number,
  key: string,
  series: Column,
  others: Column
): Figure {
  const values = [...series, ...others].filter((n) => n != null).map(Number);
  const rows = run.frames.map(({ tx }, i) => [tx.block.height, series[i], tx.error ?? 'OK']);
  const base = { title: key, headers: ['Block', key, 'Transaction'], rows };
  if (!values.length)
    return {
      ...base,
      html: blank('No numeric result for this query.'),
      note: 'Check the contract address, query message and field path.',
    };
  const h = w < 480 ? 212 : 258;
  const heights = run.frames.map((f) => f.tx.block.height);
  const lo = Math.min(0, ...values),
    max = Math.max(0, ...values);
  const { x, y, body, b, t } = axes(w, h, lo, max === lo ? 1 : max);
  const block = (i: number) =>
    x((heights[i] - heights[0]) / Math.max(1, heights.at(-1)! - heights[0]));
  let path = body + line(block(pos), t, block(pos), b, orange, 1, '3 3');
  const every = Math.ceil(heights.length / Math.max(2, (w - 100) / 42));
  for (let i = 0; i < series.length; i++) {
    const v = series[i],
      X = block(i);
    if (i === pos || (i % every === 0 && Math.abs(pos - i) >= every))
      path += text(X, b + 21, heights[i], 'middle', i === pos ? ink : dim);
    if (v == null) continue;
    const Y = y(Number(v));
    if (i && series[i - 1] != null) {
      const prev = y(Number(series[i - 1])),
        prevX = block(i - 1);
      const color = i <= pos ? orange : dim;
      path += line(prevX, prev, X, prev, color, 2) + line(X, prev, X, Y, color, 2);
    }
  }
  series.forEach((v, i) => {
    if (v != null) path += marker(block(i), y(Number(v)), i === pos);
  });
  return {
    ...base,
    html: stats(stat(key, series[pos]), stat('Previous block', series[pos - 1])) + svg(w, h, path),
    note: 'The horizontal axis shows block height. A gap means the call returned no numeric value at that block.',
  };
}

function curve(s: Scenario, run: Run, pos: number, w: number, other?: Run): Figure {
  const { x: xKey, y: yKey } = s.amm!;
  const readings = ({ frames }: Run) =>
    frames.map(({ tx, values }) => ({ block: tx.block.height, a: values[xKey], b: values[yKey] }));
  const data = readings(run),
    all = other ? [...data, ...readings(other)] : data;
  const positive = ({ a, b }: (typeof data)[number]) => Number(a) > 0 && Number(b) > 0;
  const usable = all.filter(positive);
  const current = data[pos],
    previous = data.slice(0, pos).filter(positive).at(-1);
  const base = {
    title: 'Constant product curve',
    headers: ['Block', xKey, yKey],
    rows: data.map((p) => [p.block, p.a, p.b]),
  };
  if (!positive(current))
    return {
      ...base,
      html: blank('The pool has no reserves at this block.'),
      note: 'The curve appears when both reserves are positive.',
    };
  const points = usable.map((p) => Number(p.a));
  // Anchor the window to the first funded pool so a slider changes the
  // trade's position instead of rescaling the entire plot on each tick.
  const seed = Math.min(
    ...[data.find(positive), other && readings(other).find(positive)]
      .filter(Boolean)
      .map((p) => Number(p!.a))
  );
  const low = Math.min(seed * 0.65, Math.min(...points) * 0.9),
    high = Math.max(seed * 1.7, Math.max(...points) * 1.1);
  const before = previous ?? current;
  const k = Number(before.a) * Number(before.b);
  const h = w < 480 ? 218 : 278;
  const top = (Math.max(...usable.map((p) => Number(p.a) * Number(p.b))) / low) * 1.04;
  const bottom = (Math.min(...usable.map((p) => Number(p.a) * Number(p.b))) / high) * 0.92;
  const { x, y, body, l, b } = axes(w, h, bottom, top);
  const X = (a: number) => x((a - low) / (high - low));
  const ticks = w < 480 ? 2 : 4;
  let path = body;
  for (let i = 0; i <= ticks; i++)
    path += text(x(i / ticks), b + 20, compact(low + (i / ticks) * (high - low)), 'middle');
  const a = Number(current.a),
    v = Number(current.b);
  const A = X(a),
    B = y(v),
    A0 = X(Number(before.a)),
    B0 = y(Number(before.b));
  // The contract can retain a fee. Plot both measured points independently
  // of the reference curve instead of forcing their products to agree.
  const f = (q: number) => y(k / (low + (high - low) * q));
  const segment = (start: number, end: number) => {
    const n = Math.max(2, Math.ceil(Math.abs(end - start) / 4));
    return Array.from({ length: n + 1 }, (_, i) => {
      const px = start + ((end - start) * i) / n;
      return (i ? 'L' : 'M') + px.toFixed(2) + ' ' + f((px - l) / (x(1) - l)).toFixed(2);
    }).join('');
  };
  for (let px = l; px < Math.max(A, A0); px += 8)
    path += line(px, f((px - l) / (x(1) - l)), px, b, grid, 2);
  path += `<path d="${segment(l, x(1))}" fill="none" stroke="${dim}" stroke-width="1.5"/>`;
  path += line(A, B, A, b, orange, 1, '4 4') + line(l, B, A, B, orange, 1, '4 4');
  let motion = '';
  if (previous && A !== A0) {
    path += line(A0, B0, A0, b, dim, 1, '3 5') + line(l, B0, A0, B0, dim, 1, '3 5');
    motion = segment(A0, A) + 'L' + A + ' ' + B;
    path += `<path d="${motion}" stroke="${orange}" stroke-width="4" fill="none"/>`;
    path += marker(A0, B0, false);
    if (Math.abs(A0 - A) > 48) path += text(A0 + 7, B0 - 21, 'Before', 'start', ink);
  }
  path +=
    `<g data-trajectory="${motion}" transform="translate(${A} ${B})">${marker(0, 0, true)}</g>` +
    text(A, B - 16, '#' + current.block, 'middle', orange, 14);
  const moves = transfers(run.frames[pos]);
  const caption =
    moves.length === 2 && moves[0].to === moves[1].from && moves[0].from === moves[1].to
      ? `Account ${moves[0].from} traded ${number(moves[0].amount)} ${moves[0].asset} for ${number(moves[1].amount)} ${moves[1].asset}.`
      : !previous
        ? 'The first deposit sets the reserve ratio.'
        : A === A0 && B === B0
          ? 'Neither reserve changed in this block.'
          : 'The reserves changed in this block.';
  return {
    ...base,
    html: stats(stat('X / ' + xKey, current.a), stat('Y / ' + yKey, current.b)) + svg(w, h, path),
    note:
      caption +
      ' The gray curve shows where the product of the reserves stays constant. The orange square marks the recorded balances.',
  };
}

function bars(s: Scenario, run: Run, pos: number, w: number, health: boolean, other?: Run): Figure {
  const map = health ? s.lending!.accounts : s.votes!.choices;
  const limit = health ? s.lending!.line : 0;
  const names = Object.entries(map);
  const keyIsPercent = (name: string) => map[name].endsWith('%');
  const all = [...run.frames, ...(other?.frames ?? [])];
  const top = Math.max(
    1,
    limit * 1.15,
    ...all.flatMap((f) => names.map(([, key]) => Number(f.values[key] ?? 0)))
  );
  const rows = names.map(([name, key]) => [
    name,
    run.frames[pos].values[key],
    run.frames[pos - 1]?.values[key],
  ]);
  const l = w < 480 ? 78 : 132,
    r = w - 64;
  const X = (v: number) => l + (Math.max(0, v) / top) * (r - l);
  const h = rows.length * 58 + 78;
  let body = '';
  for (let i = 0; i <= 4; i++) body += line(X((top * i) / 4), 38, X((top * i) / 4), h - 22);
  rows.forEach(([name, v, prior], i) => {
    const y = 62 + i * 58,
      end = X(Number(v));
    body +=
      text(4, y + 4, short(name!, w < 480 ? 9 : 15), 'start', ink, 13) +
      box(l, y - 11, r - l, 22, 'var(--surface)');
    if (v != null) {
      body += box(
        l,
        y - 11,
        end - l,
        22,
        health && Number(v) < limit ? 'var(--cws-fail-aa)' : orange
      );
      body += text(
        w - 2,
        y + 4,
        compact(Number(v)) + (health && keyIsPercent(name!) ? '%' : ''),
        'end',
        ink,
        13
      );
    } else body += text(w - 2, y + 4, '·', 'end');
    if (prior != null) body += line(X(Number(prior)), y - 16, X(Number(prior)), y + 16, ink, 2);
  });
  if (health)
    body +=
      line(X(limit), 32, X(limit), h - 20, ink, 1, '4 3') +
      text(X(limit), 21, `Limit ${limit}`, 'middle', ink);
  return {
    title: health ? 'Loan health' : 'Vote weights',
    headers: [
      health ? 'Account' : 'Choice',
      health ? 'Health' : 'Weight',
      'Previous block',
      ...(health ? ['Liquidation line'] : []),
    ],
    rows: rows.map((row) => (health ? [...row, limit] : row)),
    html: svg(w, h, body),
    note:
      (health
        ? 'The dashed line marks the liquidation threshold. '
        : 'Each bar shows the weight cast for one option. ') +
      'A solid tick marks the value at the previous block.',
  };
}

function lanes(run: Run, pos: number, w: number, money: boolean): Figure {
  const frame = run.frames[pos];
  const flow = money ? run.frames.slice(0, pos + 1).flatMap(transfers) : [];
  const calls = money ? [] : sequence(frame.tx);
  const entries = money
    ? flow.map((e) => ({
        from: e.from,
        to: e.to,
        label: number(e.amount) + ' ' + e.asset,
        tag: '#' + e.block + ' ' + e.operation,
        reverse: false,
        active: e.block === frame.tx.block.height,
      }))
    : calls.map((e) => ({
        from: e.from,
        to: e.to,
        label:
          e.kind === 'instantiate'
            ? (frame.contracts.find((c) => c.address === e.to)?.name ?? e.handler)
            : e.handler,
        tag: e.kind,
        reverse: e.kind === 'reply',
        active: e.kind !== 'query',
      }));
  const title = money ? 'Transfers by block' : 'Message sequence';
  const headers = money
    ? ['Block', 'Operation', 'From', 'To', 'Amount', 'Asset']
    : ['Depth', 'Call', 'From', 'To', 'Handler or contract', 'Error'];
  const rows = money
    ? flow.map((e) => [e.block, e.operation, e.from, e.to, e.amount, e.asset])
    : calls.map((e, i) => [e.depth, e.kind, e.from, e.to, entries[i].label, e.error]);
  const actors = Array.from(new Set(entries.flatMap((e) => [e.from, e.to])));
  const rail = money ? Math.min(w * 0.4, 184) : Math.min(218, w * 0.42);
  const count = actors.length;
  const dense = w < 475 || w - rail < count * 90;
  const note = money
    ? 'Arrows show completed transfers through this block.' +
      (flow.some((e) => e.operation === 'mint' || e.operation === 'burn')
        ? ' Mint and burn arrows connect an account to the contract that changes the supply.'
        : '')
    : calls.some((c) => c.kind === 'reply')
      ? 'A dashed arrow marks a reply. A contract receives the result of an earlier call in its reply handler.'
      : frame.tx.ok
        ? 'Calls appear in execution order. A loop marks a call that a contract sends to itself.'
        : 'The call failed. The rollback restores the state from before this transaction.';
  if (entries.length === 0)
    return { title, headers, rows, note, html: blank('No transfers through this block.') };
  const pitch = dense ? 62 : 54;
  const start = dense ? 20 : 62;
  const h = start + pitch * entries.length + 16;
  const X = (name: string) => rail + ((actors.indexOf(name) + 0.5) / count) * (w - rail);
  let body = '';
  if (!dense)
    for (const actor of actors) {
      const x = X(actor);
      body +=
        box(x - 4, 15, 8, 8, actor.startsWith('contract') ? orange : ink) +
        text(x, 40, short(actor, 12), 'middle', ink) +
        line(x, 50, x, h - 12);
    }
  entries.forEach((e, i) => {
    const y = start + pitch * i;
    const color = e.active ? orange : dim;
    const x = dense ? 32 : X(e.from),
      r = dense ? w - 32 : X(e.to),
      Y = y + (dense ? 31 : 18);
    const name =
      e.tag + (money ? '   ' : e.tag === e.label ? '' : ' / ') + (e.tag === e.label ? '' : e.label);
    body += line(0, y - 8, w, y - 8, grid, 1, '2 5');
    if (dense) {
      body +=
        text(10, y + 10, short(name, Math.floor(w / 8) - 2), 'start', color, 13) +
        text(10, Y + 4, short(e.from, 13), 'start', ink) +
        text(w - 10, Y + 4, short(e.to, 13), 'end', ink);
    } else {
      body +=
        e.label === e.tag
          ? text(8, Y + 4, e.tag, 'start', ink, 13)
          : text(8, Y - 5, e.tag, 'start', dim) +
            text(8, Y + 12, short(e.label, Math.floor((rail - 10) / 8)), 'start', ink, 13);
    }
    const a = dense ? 112 : x,
      b = dense ? w - 112 : r;
    const head = (u: number, v: number, s: number) =>
      `<path fill="${color}" d="M${u} ${v}l${-s * 9} -5v10Z"/>`;
    if (a === b)
      body +=
        `<path d="M${a} ${Y - 7}h24v16h-24" stroke="${color}" stroke-width="2" fill="none"/>` +
        head(a, Y + 9, -1);
    else body += line(a, Y, b, Y, color, 2, e.reverse ? '5 4' : '') + head(b, Y, Math.sign(b - a));
    body += box(a - 3, Y - (a === b ? 10 : 3), 6, 6, color);
  });
  return { title, headers, rows, note, html: svg(w, h, body) };
}
function drawers(run: Run, pos: number): Figure {
  const frame = run.frames[pos],
    rows = storage(frame, run.frames[pos - 1]);
  const html = frame.contracts
    .map((c) => {
      const fields = rows.filter((row) => row.address === c.address);
      return `<div class="cv-file"><strong>${escape(c.address)} / ${escape(c.name)}</strong>${
        fields
          .map(
            (f) =>
              `<details class="cv-drawer" data-field="${escape(JSON.stringify([f.address, f.key]))}" data-change="${f.change}"><summary><span>${escape(f.key)}</span><code>${escape(f.value ?? 'Empty')}</code><small>${f.change}</small></summary>
        <pre>Previous  ${escape(f.old ?? 'Absent')}\nCurrent   ${escape(f.value ?? 'Absent')}</pre></details>`
          )
          .join('') || blank('No fields stored.')
      }</div>`;
    })
    .join('');
  return {
    title: 'Contract storage',
    headers: ['Contract', 'Field', 'Previous', 'Current', 'Change'],
    rows: rows.map((f) => [f.address, f.key, f.old, f.value, f.change]),
    html: html || blank('No contract instances.'),
    note: 'Open a field to compare its value with the previous block. Highlighted fields changed in this transaction.',
  };
}

export function figure(
  s: Scenario,
  run: Run,
  pos: number,
  view: View,
  width: number,
  key: string,
  series: Column,
  other?: Run,
  otherSeries: Column = []
): Figure {
  const w = Math.min(1000, Math.max(288, Math.floor(width)));
  switch (view) {
    case 'chart':
      return chart(run, pos, w, key, series, otherSeries);
    case 'amm':
      return curve(s, run, pos, w, other);
    case 'votes':
    case 'lending':
      return bars(s, run, pos, w, view === 'lending', other);
    case 'messages':
    case 'flow':
      return lanes(run, pos, w, view === 'flow');
    case 'storage':
      return drawers(run, pos);
  }
}

export function table({ title, headers, rows }: Pick<Figure, 'title' | 'headers' | 'rows'>) {
  return `<div class="cv-scroll" role="region" aria-label="${escape(title)}" tabindex="0"><table><caption>${escape(title)}</caption>
    <thead><tr>${headers.map((h) => `<th scope="col">${escape(h)}</th>`).join('')}</tr></thead><tbody>${rows
      .map((row) => `<tr>${row.map((v) => `<td>${escape(v ?? '·')}</td>`).join('')}</tr>`)
      .join('')}</tbody></table>
      ${rows.length ? '' : blank('No records at this block.')}</div>`;
}
