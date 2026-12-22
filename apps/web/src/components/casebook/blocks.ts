import { stamp } from './mark';
import {
  readInputs,
  type Diagram,
  type Reading,
  type Inputs,
} from '../../../../../packages/viz/blocks/astroport';
import { count, figure, stages, titles } from '../../../../../packages/viz/blocks/figures';
import { stack, label, ink, accent } from '../../../../../packages/viz/blocks/grid';

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const pending = new Map<HTMLElement, { id: Diagram; values: Inputs; done: (r?: Reading) => void }>();
let worker: Worker | undefined,
  running = false;

// A drag can issue many more requests than the parser can answer during
// startup. Keep only the newest unstarted experiment for each figure.
function schedule() {
  const next = pending.entries().next().value;
  if (running || !next) return;
  const [root, job] = next;
  pending.delete(root);
  running = true;
  function finish(reading?: Reading) {
    running = false;
    if (!reading) {
      worker?.terminate();
      worker = undefined;
    }
    job.done(reading);
    schedule();
  }
  try {
    worker ??= new Worker(new URL('./blocks.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => finish(data.reading);
    worker.onerror = () => finish();
    worker.postMessage({
      id: job.id,
      values: job.values,
      base: new URL(root.dataset.base!, location.href).href,
    });
  } catch {
    finish();
  }
}
function travel(root: HTMLElement, duration: number) {
  if (reduced.matches) return;
  for (const g of root.querySelectorAll<SVGGElement>('[data-journey]')) {
    for (const animation of g.getAnimations()) animation.cancel();
    const points = g.dataset.journey!.split(' ');
    const frames = points.map((pair, i) => {
      const [x, y] = pair.split(',').map(Number);
      return {
        transform: 'translate(' + x + 'px,' + (y - 9) + 'px)',
        opacity: 1,
        offset: i / (points.length - 1),
      };
    });
    g.animate(frames, { duration, easing: 'ease-in-out' });
  }
}
function grow(drawing: HTMLElement, previous: number[]) {
  if (reduced.matches) return;
  drawing.querySelectorAll<SVGGElement>('[data-column]').forEach((g, i) => {
    const [size, height, color, pitch] = g.dataset.column!.split(',');
    const from = previous[i];
    if (from === undefined || from === +height) return;
    const start = performance.now();
    function update(now: number) {
      if (!g.isConnected) return;
      const t = reduced.matches ? 1 : Math.min(1, Math.max(0, now - start) / 230);
      const value = +height + (from - +height) * (1 - t) ** 3;
      g.dataset.height = String(value);
      g.innerHTML = stack(+size, value, color === 'hot' ? 'hot' : 'white', +pitch);
      if (t < 1) requestAnimationFrame(update);
    }
    update(start);
  });
}

function download(root: HTMLElement, id: Diagram, reading: Reading, step: number) {
  const original = root.querySelector('svg')!;
  // Rebuild the settled geometry. A live stack can be between two heights.
  const f = figure(id, reading, step);
  const doc = new DOMParser().parseFromString(stamp(f.svg), 'image/svg+xml');
  const svg = doc.documentElement;
  const style = getComputedStyle(original);
  const height = original.viewBox.baseVal.height;
  const total = height + 34 + (f.stats.length ? 36 : 0);
  svg.setAttribute('viewBox', '0 -28 480 ' + total);
  svg.setAttribute('height', String(2 * total));
  const bg = svg.querySelector('rect')!;
  bg.setAttribute('height', String(total));
  bg.setAttribute('y', '-28');
  const stats = f.stats.map(([name, value], i) => {
    const x = ((i + 0.5) * 480) / f.stats.length;
    return label(x, height + 12, name, ink, 10) + label(x, height + 29, value, accent, 12);
  });
  svg.insertAdjacentHTML('beforeend', label(240, -7, titles[id], ink, 14) + stats.join(''));
  for (const key of [
    'paper',
    'ink',
    'dim',
    'accent',
    'deck',
    'side',
    'cap',
    'silver',
    'shade',
    'rule-ink',
    'signal',
  ]) {
    (svg as Element & { style: CSSStyleDeclaration }).style.setProperty(
      '--' + key,
      style.getPropertyValue('--' + key),
    );
  }
  svg.querySelectorAll('[data-journey]').forEach((g) => g.remove());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }),
  );
  a.download = root.id + '.svg';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function setup(root: HTMLElement) {
  const id = root.dataset.figure as Diagram;
  const select = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const drawing = select('.drawing'),
    status = select('.reading'),
    note = select('.notice');
  const inputs = Array.from(root.querySelectorAll('input'));
  const play = select<HTMLButtonElement>('[data-play]');
  const fail = select('[data-fail]');
  const save = select<HTMLButtonElement>('[data-svg]');
  const params = new URL(location.href).searchParams;
  let reading: Reading = JSON.parse(root.dataset.reading!);
  const initial = readInputs(id, new URLSearchParams());
  if (id === 'route' && reading.kind === 'route') initial.minimum = Number(reading.minimum);
  const values = readInputs(id, params, initial);
  let revision = 0,
    timer = 0;
  function link() {
    const url = new URL(location.href);
    for (const [key, value] of Object.entries(values)) {
      if (value === initial[key]) url.searchParams.delete(key);
      else url.searchParams.set(key, String(value));
    }
    return url;
  }
  let linkUpdate = 0;
  function updateURL() {
    // A range emits input for every pixel. Coalesce history writes so a
    // long drag cannot exhaust the browser's history update limit.
    clearTimeout(linkUpdate);
    linkUpdate = window.setTimeout(() => history.replaceState(history.state, '', link()), 120);
  }
  function controls() {
    for (const input of inputs) {
      const n = values[input.name];
      if (input.valueAsNumber !== n) input.value = String(n);
      if (input.type === 'range') {
        input.style.setProperty('--fill', (100 * (n - +input.min)) / (+input.max - +input.min) + '%');
        input.nextElementSibling!.textContent = count(n);
      }
    }
    for (const b of root.querySelectorAll<HTMLElement>('[data-step]')) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.step) === values.step));
    }
    if (fail && reading.kind === 'route') fail.textContent = reading.ok ? 'Fail by 1 C' : 'Match payout';
  }
  function draw(animate = true) {
    const f = figure(id, reading, values.step);
    const previous = Array.from(drawing.querySelectorAll<SVGGElement>('[data-column]'), (g) =>
      Number(g.dataset.height ?? g.dataset.column!.split(',')[1]),
    );
    drawing.innerHTML = stamp(f.svg);
    status.textContent = f.description;
    root.querySelectorAll('dd').forEach((dd, i) => (dd.textContent = f.stats[i][1]));
    root.querySelectorAll('tbody tr').forEach((tr, i) => {
      Array.from(tr.children).forEach((cell, j) => (cell.textContent = f.rows[i][j]));
    });
    controls();
    if (animate) {
      grow(drawing, previous);
      travel(root, id === 'machine' ? 4600 : id === 'route' ? 1050 : 450);
    }
  }
  function stop() {
    clearInterval(timer);
    timer = 0;
    if (play && id === 'route')
      play.textContent = values.step > 0 && values.step < stages.length - 1 ? 'Continue' : 'Play route';
  }
  function request() {
    const version = ++revision;
    stop();
    controls();
    save.disabled = true;
    root.setAttribute('aria-busy', 'true');
    note.hidden = true;
    const waiting = setTimeout(() => {
      if (version === revision) {
        note.hidden = false;
        note.textContent = 'Running the CWScript contracts locally…';
      }
    }, 400);
    pending.set(root, {
      id,
      values: { ...values },
      done(result) {
        clearTimeout(waiting);
        if (version !== revision) return;
        note.hidden = !!result;
        if (result) {
          save.disabled = false;
          reading = result;
          draw();
        } else {
          note.textContent =
            'The simulation stopped. The last completed result is still shown. Change a setting to retry.';
        }
        root.setAttribute('aria-busy', 'false');
      },
    });
    schedule();
  }
  function jump(step: number) {
    values.step = step;
    draw();
    if (!timer) stop();
    updateURL();
  }
  for (const input of inputs) {
    input.addEventListener('input', () => {
      if (!input.validity.valid || !Number.isSafeInteger(input.valueAsNumber)) return;
      values[input.name] = input.valueAsNumber;
      if (id === 'route') values.step = 6;
      updateURL();
      request();
    });
    input.addEventListener('change', () => {
      controls();
      clearTimeout(linkUpdate);
      history.replaceState(history.state, '', link());
    });
  }
  for (const b of root.querySelectorAll<HTMLElement>('[data-step]')) {
    b.onclick = () => {
      stop();
      jump(Number(b.dataset.step));
    };
  }
  if (fail && reading.kind === 'route') {
    const threshold = Number(reading.payout);
    fail.onclick = () => {
      values.minimum = values.minimum > threshold ? threshold : threshold + 1;
      values.step = 6;
      updateURL();
      request();
    };
  }
  if (play)
    play.onclick = () => {
      if (id === 'machine') {
        travel(root, 4600);
        return;
      }
      if (timer) {
        stop();
        return;
      }
      if (!values.step || values.step === stages.length - 1) jump(0);
      play.textContent = 'Pause';
      timer = window.setInterval(() => {
        jump(values.step + 1);
        if (values.step === stages.length - 1) stop();
      }, 1850);
    };
  if (id === 'machine') {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          travel(root, 4600);
          observer.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(drawing);
    const visibility = () => (play.hidden = reduced.matches);
    visibility();
    reduced.addEventListener('change', visibility);
  }
  const copy = select('[data-copy-url]');
  copy.onclick = async () => {
    const url = link();
    url.hash = root.id;
    try {
      await navigator.clipboard.writeText(url.href);
      copy.textContent = 'Copied';
      setTimeout(() => (copy.textContent = 'Copy link'), 1400);
    } catch {
      window.prompt('Link to these settings', url.href);
    }
  };
  save.onclick = () => download(root, id, reading, values.step);
  // A pointer or keyboard entering a figure is enough notice to parse its
  // port. Readers who only view the static page need no interpreter.
  const warm = () => {
    if (running || pending.size || revision) return;
    pending.set(root, { id, values: { ...initial }, done: () => {} });
    schedule();
  };
  root.addEventListener('pointerenter', warm, { once: true });
  root.addEventListener('focusin', warm, { once: true });
  controls();
  select('.controls').hidden = false;
  select('.exports').hidden = false;
  if (Object.keys(initial).some((key) => key !== 'step' && values[key] !== initial[key])) request();
  else if (values.step) {
    draw(false);
    stop();
  }
}
document.querySelectorAll<HTMLElement>('[data-figure]').forEach(setup);
