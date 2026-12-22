import { backend, type RecordedBundle, type Playback } from './backend';
import {
  balances,
  defaults,
  checkControls,
  transfers,
  type Run,
  type Controls,
  type Bundle,
  type Metric,
  type View,
} from '../../../../../packages/viz';
import {
  escape as esc,
  figure,
  table,
  number,
  type Column,
} from '../../../../../packages/viz/figures';

const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById('cv-' + id) as T;
const button = (id: string) => byId<HTMLButtonElement>(id);
const desk = byId('desk'),
  settings = byId('settings'),
  output = byId('panels'),
  status = byId('status');
const choice = byId<HTMLSelectElement>('choice'),
  series = byId<HTMLSelectElement>('series');
const time = byId<HTMLInputElement>('time'),
  play = button('play');
const compact = byId<HTMLSelectElement>('compact');
const form = document.querySelector<HTMLFormElement>('#cv-query form')!;
const main = document.querySelector<HTMLElement>('main.cv')!;
const url = new URL(main.dataset.url!, location.href);
const directory = new URL(main.dataset.engine!, location.href);
const gallery = [...main.querySelectorAll<HTMLAnchorElement>('[data-scenario]')];
const names: Record<View, string> = {
  amm: 'Pool curve',
  lending: 'Loan health',
  votes: 'Vote weights',
  flow: 'Transfers',
  messages: 'Messages',
  storage: 'Storage',
  chart: 'Charts',
};
const comparisonLabels = ['Original (A)', 'Branch (B)'];
const customKey = 'Custom query';
type Track = { run: Run; recorder: Playback; columns: Record<string, Column> };
let bundle: Bundle, create: () => Playback, active: Track, original: Track | undefined;
let pos = 0,
  view: View,
  tabular = false,
  timer: number | undefined,
  custom: Metric | undefined;
let loading = 0;

function track(recorder: Playback, values: Controls): Track {
  const run = recorder.run(values);
  const columns: Record<string, Column> = Object.fromEntries(
    Object.keys(bundle.scenario.metrics ?? {}).map((k) => [k, run.frames.map((f) => f.values[k])])
  );
  for (const [label, values] of Object.entries(balances(run))) {
    if (!Object.hasOwn(columns, label)) columns[label] = values;
  }
  if (custom) columns[customKey] = recorder.series(custom);
  return { run, recorder, columns };
}
function populate(key = series.value) {
  const keys = [
    ...new Set([...Object.keys(active.columns), ...Object.keys(original?.columns ?? {})]),
  ];
  series.replaceChildren(...keys.map((k) => new Option(k, k)));
  if (keys.includes(key)) series.value = key;
  series.disabled = !keys.length;
}
function available() {
  const s = bundle.scenario;
  const views: View[] = [];
  if (s.amm) views.push('amm');
  if (s.lending) views.push('lending');
  if (s.votes) views.push('votes');
  if (
    s.view === 'flow' ||
    active.run.frames.some((f) => transfers(f).length) ||
    Object.values(s.actors).some((a) => a.length)
  )
    views.push('flow');
  views.push('messages', 'storage', 'chart');
  return views;
}
function column(t: Track) {
  return t.columns[series.value] ?? t.run.frames.map(() => null);
}
function draw(animate = false) {
  const width = output.clientWidth;
  if (!width || !active) return;
  const pair = original ? [original, active] : [active];
  const half = pair.length === 2 && width >= 650;
  output.classList.toggle('cv-columns', half);
  // Scrubbing must not close a field the reader is following. Track it by
  // contract and storage key, since keys can disappear between blocks.
  const open = [...output.children].map(
    (section) =>
      new Set(
        [...section.querySelectorAll<HTMLDetailsElement>('details[open]')].map(
          (el) => el.dataset.field
        )
      )
  );
  output.innerHTML = pair
    .map((t, i) => {
      const other = pair.length === 1 ? undefined : pair[1 - i];
      const f = figure(
        bundle.scenario,
        t.run,
        pos,
        view,
        half ? width / 2 - 25 : width - 24,
        series.value || 'Numeric query',
        column(t),
        other?.run,
        other ? column(other) : []
      );
      const label = other
        ? `<div class="cv-stamp">${comparisonLabels[i]}<span>${esc(t.run.frames[pos].tx.error ?? 'OK')}</span></div>`
        : '';
      return `<section aria-label="${esc(f.title)}">${label}${tabular ? table(f) : f.html + `<p class="cv-note">${esc(f.note)}</p>`}</section>`;
    })
    .join('');
  [...output.children].forEach((section, i) => {
    for (const drawer of section.querySelectorAll<HTMLDetailsElement>('details[data-field]')) {
      if (open[i]?.has(drawer.dataset.field)) drawer.open = true;
    }
  });
  if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const marker of output.querySelectorAll<SVGGElement>('g[data-trajectory]')) {
      if (!marker.dataset.trajectory) continue;
      const motion = document.createElementNS('http://www.w3.org/2000/svg', 'animateMotion');
      // Move between measured endpoints only when stepping forward.
      motion.setAttribute('path', marker.dataset.trajectory);
      motion.setAttribute('dur', '600ms');
      motion.setAttribute('begin', 'indefinite');
      marker.setAttribute('transform', 'translate(0 0)');
      motion.setAttribute('fill', 'freeze');
      marker.append(motion);
      motion.beginElement();
    }
  }
}
function saveLink() {
  const s = bundle.scenario,
    p = new URLSearchParams({ scenario: s.id, block: String(pos + 1), view });
  if (tabular) p.set('table', '1');
  if (view === 'chart' && series.value !== customKey && series.value) p.set('metric', series.value);
  for (const [key, preset] of Object.entries(defaults(s))) {
    if (active.run.controls[key] !== preset) p.set('p.' + key, String(active.run.controls[key]));
    if (original) p.set('a.' + key, String(original.run.controls[key]));
  }
  if (original) p.set('compare', '1');
  const next = url.pathname + '?' + p;
  if (location.pathname + location.search !== next) history.replaceState(null, '', next);
}
function compare() {
  const container = byId('diff');
  container.hidden = !original;
  if (!original) return;
  const a = original,
    b = active;
  const labels = [...new Set([...Object.keys(a.columns), ...Object.keys(b.columns)])];
  const rows = labels.map((k) => [k, a.columns[k]?.[pos], b.columns[k]?.[pos]]);
  const tx = (track: Track) => track.run.frames[pos].tx.error ?? 'OK';
  rows.unshift(['Result', tx(a), tx(b)]);
  container.innerHTML = table({
    title: 'Comparison at block ' + (pos + 1),
    headers: ['Measurement', ...comparisonLabels],
    rows,
  });
}
function render(animate = false) {
  const { scenario: s } = bundle;
  const { frames } = active.run;
  const { tx } = frames[pos];
  compact.value = view;
  for (const b of main.querySelectorAll<HTMLElement>('[data-view]'))
    b.setAttribute('aria-pressed', String(view === b.dataset.view));
  button('table').setAttribute('aria-pressed', String(tabular));
  byId('metrics').hidden = view !== 'chart';
  time.value = String(pos + 1);
  time.setAttribute('aria-valuetext', `Block ${tx.block.height}, ${s.steps[pos].label}`);
  byId('block').textContent = `Block ${tx.block.height} / ${frames.length}`;
  button('prev').disabled = pos === 0;
  button('next').disabled = pos === frames.length - 1;
  for (const [i, b] of [...byId('steps').querySelectorAll('button')].entries()) {
    const entry = frames[i].tx;
    b.setAttribute('aria-pressed', String(i === pos));
    b.classList.toggle('cv-error', !entry.ok);
    b.title = `Block ${entry.block.height}. ${s.steps[i].label}. ${entry.error ?? 'OK'}`;
    b.textContent = (entry.ok ? '' : '× ') + String(entry.block.height).padStart(2, '0');
    b.setAttribute('aria-label', b.textContent + ' · ' + b.title);
  }
  const receipt = byId('receipt');
  receipt.innerHTML = `<span>${esc(tx.sender)} / ${esc(s.steps[pos].label)}</span><strong class="${tx.ok ? '' : 'cv-error'}">${tx.ok ? 'Committed' : 'Rolled back · ' + esc(tx.error)}</strong>`;
  byId('json').textContent = JSON.stringify(tx, null, 2);
  draw(animate);
  compare();
  saveLink();
}
function stop() {
  window.clearInterval(timer);
  timer = undefined;
  play.textContent = 'Play';
}
function seek(index: number) {
  stop();
  const forward = index === pos + 1;
  pos = index;
  render(forward);
}
function message(e: unknown) {
  status.hidden = false;
  status.textContent = e instanceof Error ? e.message : String(e);
}
function update(values: Controls) {
  stop();
  try {
    active = track(active.recorder, values);
    status.hidden = true;
    for (const input of main.querySelectorAll<HTMLInputElement>('[data-control]')) {
      const key = input.dataset.control!;
      input.value = String(values[key]);
      input.previousElementSibling!.textContent =
        (original ? 'A ' + number(original.run.controls[key]) + ' / B ' : '') + number(values[key]);
    }
    button('pin').textContent = original ? 'End comparison' : 'Branch & compare';
    byId('hint').textContent = original
      ? 'Change a slider to replay from the first affected call. A keeps your original settings.'
      : 'Branch to keep this run beside a second run as you change the inputs.';
    populate();
    render();
  } catch (e) {
    message(e);
  }
}
function loadValues(bundle: Bundle, p: URLSearchParams, prefix: string) {
  const values = defaults(bundle.scenario);
  for (const key of Object.keys(values))
    if (p.has(prefix + key)) values[key] = Number(p.get(prefix + key));
  try {
    checkControls(bundle.scenario, values);
    return values;
  } catch {
    return defaults(bundle.scenario);
  }
}
async function openScenario() {
  stop();
  const generation = ++loading;
  const p = new URLSearchParams(location.search);
  const id =
    gallery.find((a) => a.dataset.scenario === p.get('scenario'))?.dataset.scenario ??
    gallery[0].dataset.scenario!;
  choice.value = id;
  for (const item of gallery)
    item.setAttribute('aria-current', item.dataset.scenario === id ? 'true' : 'false');
  desk.hidden = settings.hidden = byId('records').hidden = true;
  status.hidden = false;
  status.textContent = 'Loading the local chain…';
  try {
    const response = await fetch(new URL(id + '.json', url));
    if (!response.ok) throw Error('Could not load ' + id + '.');
    const data: RecordedBundle = await response.json();
    const factory = await backend(data, directory);
    if (generation !== loading) return;
    output.replaceChildren();
    bundle = data;
    create = factory;
    const s = bundle.scenario;
    custom = undefined;
    original = p.has('compare') ? track(create(), loadValues(data, p, 'a.')) : undefined;
    const controls = loadValues(data, p, 'p.');
    active = track(create(), controls);
    const n = Number(p.get('block'));
    pos =
      (Number.isInteger(n) && n >= 1 && n <= s.steps.length ? n : (s.focus ?? s.steps.length)) - 1;
    const views = available();
    const requested = p.get('view') as View;
    view = views.includes(requested)
      ? requested
      : s.view && views.includes(s.view)
        ? s.view
        : views[0];
    tabular = p.has('table');
    document.title = s.title + ' | CWSimulate | CWScript';
    byId('title').textContent = s.title;
    byId('backend').textContent = s.wasm ? 'Release Wasm' : 'Interpreter';
    byId('description').textContent = s.description;
    compact.replaceChildren(...views.map((v) => new Option(names[v], v)));
    byId('views').innerHTML = views
      .map((key) => `<button data-view="${key}">${names[key]}</button>`)
      .join('');
    time.max = String(s.steps.length);
    byId('steps').innerHTML = s.steps.map((_, i) => `<button data-step="${i}"></button>`).join('');
    byId('sliders').innerHTML = Object.entries(s.parameters ?? {})
      .map(
        ([key, param]) =>
          `<label>${esc(param.label)}<output></output><input type="range" data-control="${esc(key)}" aria-label="${esc(param.label)}" min="${param.min}" max="${param.max}" step="${param.step}"/></label>`
      )
      .join('');
    byId('code').innerHTML = [
      ['Scenario JSON', JSON.stringify(s, null, 2)],
      ...bundle.sources.map((src, i) => [s.sources[i].split('/').at(-1), src]),
    ]
      .map(
        ([name, src]) =>
          `<details><summary>${esc(name)}</summary><pre tabindex="0">${esc(src)}</pre></details>`
      )
      .join('');
    const seed = Object.values(s.metrics ?? {}).find((m) => 'query' in m);
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    field('address').value = seed?.address ?? 'contract0';
    field('query').value = JSON.stringify(seed?.query ?? {});
    field('path').value = seed?.path ?? '';
    form.querySelector('span')!.textContent = '';
    byId<HTMLDetailsElement>('query').open = false;
    populate(p.get('metric') ?? '');
    byId('records').hidden = desk.hidden = false;
    settings.hidden = !Object.keys(controls).length;
    update(controls);
  } catch (e) {
    if (generation === loading) message(e);
  }
}
function navigate(target: string) {
  history.pushState(null, '', target);
  void openScenario();
}
for (const item of gallery)
  item.onclick = (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(item.href);
  };
choice.onchange = () => navigate(url.pathname + '?scenario=' + choice.value);
window.addEventListener('popstate', openScenario);
byId('sliders').oninput = (e) => {
  const input = e.target as HTMLInputElement;
  update({ ...active.run.controls, [input.dataset.control!]: input.valueAsNumber });
};
button('reset').onclick = () => update(defaults(bundle.scenario));
button('pin').onclick = () => {
  if (original) original = undefined;
  else {
    original = active;
    active = track(create(), original.run.controls);
  }
  update(active.run.controls);
};
byId('steps').onclick = (e) => {
  const key = (e.target as HTMLElement).dataset.step;
  if (key !== undefined) seek(Number(key));
};
time.oninput = () => seek(time.valueAsNumber - 1);
button('prev').onclick = () => seek(pos - 1);
button('next').onclick = () => seek(pos + 1);
play.onclick = () => {
  if (timer != null) {
    stop();
    return;
  }
  if (pos === active.run.frames.length - 1) pos = 0;
  render();
  if (active.run.frames.length === 1) return;
  play.textContent = 'Pause';
  timer = window.setInterval(() => {
    pos++;
    render(true);
    if (pos === active.run.frames.length - 1) stop();
  }, 1600);
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop();
});
byId('views').onclick = (e) => {
  const next = (e.target as HTMLElement).dataset.view as View | undefined;
  if (next) {
    view = next;
    render();
  }
};
button('table').onclick = () => {
  tabular = !tabular;
  render();
};
compact.onchange = () => {
  view = compact.value as View;
  render();
};
series.onchange = () => render();
form.onsubmit = (e) => {
  e.preventDefault();
  const info = form.querySelector('span')!,
    fields = new FormData(form);
  try {
    const query = JSON.parse(String(fields.get('query')));
    if (!query || typeof query !== 'object' || Array.isArray(query))
      throw Error('Enter a JSON object.');
    const metric = {
      address: String(fields.get('address')).trim(),
      query,
      path: String(fields.get('path')).trim(),
    };
    const a = active.recorder.series(metric),
      b = original?.recorder.series(metric);
    if (![...a, ...(b ?? [])].some((n) => n != null))
      throw Error('No numeric result. Check the address and field path.');
    custom = metric;
    active.columns[customKey] = a;
    if (original && b) original.columns[customKey] = b;
    populate(customKey);
    info.textContent = 'The query stays in this tab. Shared links omit it.';
    render();
  } catch (e) {
    info.textContent = e instanceof SyntaxError ? 'Enter valid JSON.' : (e as Error).message;
  }
};
button('share').onclick = async () => {
  stop();
  try {
    await navigator.clipboard.writeText(location.href);
    button('share').textContent = 'Copied';
    setTimeout(() => (button('share').textContent = 'Copy link'), 1800);
  } catch {
    message('Copy the link from the address bar.');
  }
};
let width = 0;
new ResizeObserver(() => {
  if (width !== output.clientWidth) {
    width = output.clientWidth;
    draw();
  }
}).observe(output);
void openScenario();
