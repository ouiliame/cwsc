import { stack, label } from '../../../../../packages/viz/blocks/grid';
import type { Picture } from '../../../../../packages/viz/blocks/experiment';

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
type Inputs = Record<string, number>;
type Request = { base: string; values: Inputs; done: (f?: Picture) => void };
const pending = new Map<string, Request>();
let worker: Worker | undefined;
let busy = false;
const url = new URL(location.href);
let delay = 0;

// Coalesce drag events, but keep the last request for every figure on the page.
function schedule() {
  const next = pending.entries().next().value;
  if (!next || busy) return;
  const [id, { base, values, done }] = next;
  pending.delete(id);
  busy = true;
  function finish(picture?: Picture) {
    if (!picture) {
      worker?.terminate();
      worker = undefined;
    }
    busy = false;
    done(picture);
    schedule();
  }
  try {
    worker ??= new Worker(new URL('./experiment.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => finish(data.picture);
    worker.onerror = () => finish();
    worker.postMessage({ base, id, values });
  } catch {
    finish();
  }
}

function travel(root: HTMLElement, duration: number) {
  if (reduced.matches) return;
  for (const ram of root.querySelectorAll<SVGGElement>('[data-stroke]')) {
    ram.getAnimations().forEach((a) => a.cancel());
    ram.animate(
      [
        { transform: 'translateY(0)' },
        { transform: 'translateY(' + ram.dataset.stroke + 'px)' },
        { transform: 'translateY(0)' },
      ],
      { delay: duration * 0.46, duration: duration * 0.13, easing: 'ease-in-out' },
    );
  }
  for (const g of root.querySelectorAll<SVGGElement>('[data-journey]')) {
    g.getAnimations().forEach((a) => a.cancel());
    const [a, b] = (g.dataset.window ?? '0,1').split(',').map(Number);
    const frames = g.dataset.journey!.split(' ').map((point) => {
      const [x, y] = point.split(',').map(Number);
      return { transform: `translate(${x}px,${y - 8}px)`, opacity: 1 };
    });
    g.animate(frames, { duration: duration * (b - a), delay: duration * a, easing: 'ease-in-out' });
  }
}
function draw(root: HTMLElement, p: Picture) {
  const columns = () => Array.from(root.querySelectorAll<SVGGElement>('[data-column]'));
  const before = columns().map((g) => Number(g.dataset.height ?? g.dataset.column!.split(',')[1]));
  root.querySelector('.drawing')!.innerHTML = p.svg;
  root.querySelector('.reading')!.textContent = p.description;
  root.querySelectorAll('thead th').forEach((th, i) => (th.textContent = p.head[i]));
  root.querySelectorAll('tbody tr').forEach((tr, i) => {
    Array.from(tr.children).forEach((td, j) => (td.textContent = p.rows[i][j]));
  });
  if (reduced.matches) return;
  columns().forEach((g, i) => {
    const [size, h, color, pitch] = g.dataset.column!.split(',');
    if (before[i] === undefined || before[i] === +h) return;
    const start = performance.now();
    function update(now: number) {
      if (!g.isConnected) return;
      const t = reduced.matches ? 1 : Math.min(1, Math.max(0, now - start) / 250);
      const height = +h + (before[i] - +h) * (1 - t) ** 3;
      g.dataset.height = String(height);
      g.innerHTML = stack(+size, height, color === 'hot' ? 'hot' : 'white', +pitch);
      if (t < 1) requestAnimationFrame(update);
    }
    update(start);
  });
  travel(root, 1050);
}

function download(root: HTMLElement, settled: string) {
  const svg = new DOMParser().parseFromString(settled, 'image/svg+xml')
    .documentElement as unknown as SVGSVGElement;
  const style = getComputedStyle(root.querySelector('svg')!);
  for (const key of new Set(settled.match(/--[a-z-]+/g) ?? []))
    svg.style.setProperty(key, style.getPropertyValue(key));
  const h = svg.viewBox.baseVal.height + 32;
  svg.setAttribute('viewBox', '0 -32 480 ' + h);
  svg.setAttribute('height', String(2 * h));
  const bg = svg.querySelector('rect')!;
  bg.setAttribute('y', '-32');
  bg.setAttribute('height', String(h));
  svg.insertAdjacentHTML('beforeend', label(240, -9, root.getAttribute('aria-label')!, undefined, 15));
  svg.querySelectorAll('[data-journey]').forEach((g) => g.remove());
  const link = document.createElement('a');
  link.download = root.id + '.svg';
  link.href = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

function setup(root: HTMLElement) {
  const find = (s: string) => root.querySelector<HTMLElement>(s)!;
  const button = (s: string) => root.querySelector<HTMLButtonElement>(s)!;
  const inputs = Array.from(root.querySelectorAll('input'));
  const choices = Array.from(root.querySelectorAll<HTMLElement>('[data-choice]'));
  const play = button('[data-play]'),
    save = button('[data-svg]'),
    copy = button('[data-copy-url]');
  const values: Inputs = {},
    defaults: Inputs = {};
  const key = (name: string) => root.id + '.' + name;
  let settled = find('svg').outerHTML,
    revision = 0;
  function read(name: string, initial: number, min: number, max: number, step = 1) {
    defaults[name] = initial;
    const str = url.searchParams.get(key(name));
    const n = Number(str);
    values[name] =
      str && Number.isSafeInteger(n) && n >= min && n <= max && (n - min) % step === 0 ? n : initial;
  }
  function controls() {
    for (const input of inputs) {
      input.value = String(values[input.name]);
      input.style.setProperty(
        '--fill',
        ((input.valueAsNumber - +input.min) * 100) / (+input.max - +input.min) + '%',
      );
      const unit = input.dataset.unit ?? '';
      const value =
        input.valueAsNumber.toLocaleString('en-US') + (unit && unit !== '%' ? ' ' : '') + unit;
      input.nextElementSibling!.textContent = value;
      input.setAttribute('aria-valuetext', value);
    }
    for (const group of choices)
      group.querySelectorAll('button').forEach((b, i) => {
        b.setAttribute('aria-pressed', String(values[group.dataset.choice!] === i));
      });
  }
  function run() {
    const current = ++revision;
    controls();
    root.setAttribute('aria-busy', 'true');
    save.disabled = play.disabled = true;
    const note = find('.notice');
    note.hidden = true;
    const timer = setTimeout(() => {
      if (current === revision) {
        note.hidden = false;
        note.textContent = 'Running the contracts locally…';
      }
    }, 450);
    pending.set(root.id, {
      base: new URL(root.dataset.base!, location.href).href,
      values: { ...values },
      done(p) {
        clearTimeout(timer);
        if (current !== revision) return;
        note.hidden = !!p;
        if (p) {
          settled = p.svg;
          draw(root, p);
          save.disabled = play.disabled = false;
        } else
          note.textContent =
            'The simulation stopped. The previous result is still visible. Change a setting to retry.';
        root.setAttribute('aria-busy', 'false');
      },
    });
    schedule();
  }
  function change(name: string, n: number) {
    values[name] = n;
    if (defaults[name] === n) url.searchParams.delete(key(name));
    else url.searchParams.set(key(name), String(n));
    clearTimeout(delay);
    delay = window.setTimeout(() => {
      url.hash = location.hash;
      history.replaceState(history.state, '', url);
    }, 100);
    run();
  }
  for (const input of inputs) {
    read(input.name, +input.defaultValue, +input.min, +input.max, +input.step);
    input.oninput = () => change(input.name, input.valueAsNumber);
  }
  for (const group of choices) {
    const name = group.dataset.choice!;
    const buttons = Array.from(group.querySelectorAll('button'));
    read(
      name,
      buttons.findIndex((b) => b.getAttribute('aria-pressed') === 'true'),
      0,
      buttons.length - 1,
    );
    buttons.forEach((b, i) => (b.onclick = () => change(name, i)));
  }
  if (button('[data-max]')) button('[data-max]').onclick = () => change(inputs[0].name, +inputs[0].max);
  controls();
  find('.controls').hidden = false;
  find('.exports').hidden = false;
  const motion = () => {
    play.hidden = reduced.matches;
    if (reduced.matches) root.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  };
  motion();
  reduced.addEventListener('change', motion);
  play.onclick = () => travel(root, root.hasAttribute('data-opening') ? 3600 : 2100);
  save.onclick = () => download(root, settled);
  copy.onclick = async () => {
    const link = new URL(url);
    link.hash = root.id;
    try {
      await navigator.clipboard.writeText(link.href);
      copy.textContent = 'Copied';
      setTimeout(() => (copy.textContent = 'Copy link'), 1400);
    } catch {
      window.prompt('Link to these settings', link.href);
    }
  };
  if (Object.keys(values).some((k) => values[k] !== defaults[k])) run();
  else if (root.hasAttribute('data-opening') && !reduced.matches) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          if (!revision) travel(root, 3600);
        }
      },
      { threshold: 0.45 },
    );
    observer.observe(find('.drawing'));
  }
}
document.querySelectorAll<HTMLElement>('[data-experiment]').forEach(setup);
