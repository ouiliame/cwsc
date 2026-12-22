import { href } from '@/utils/site';
import { modes } from './config';
import { $, esc, option, button, blockLink, showDialog, notify, json, addrOf } from './ui';
import { ask, simulate, save, saved, restore, share, unpack } from './session';
import { createEditor } from './editor';
import { balances, panel, type Panel } from './forms';
import { steppedCode, trace } from './trace';
import { ledger, timeline } from './explorer';
import type { Example, Session, Analysis, Receipt, Call, Snapshot, Draft, Mode, File } from './types';

const explorer = $('#main').dataset.page === 'explorer';
const params = new URLSearchParams(location.search);
const modal = $<HTMLDialogElement>('#session');
const form: Panel = { kind: 'exec', address: '', handler: '', sender: 'alice' };
let catalog: Example[], session: Session, state: Snapshot;
let editor: ReturnType<typeof createEditor>, analysis: Analysis | undefined;
let readCall: (source: string) => Call;
let receipt: Receipt | undefined;
let step = 0,
  playback = 0,
  busy = false;
let pipeline = params.has('pipeline') || params.has('code');
let shown: File;
const draft = () => session.chains[session.selected];
const file = () => session.files[session.current];
const nameOf = (e: Example) => e.name.replace('Terraswap', 'TerraSwap ') + '.cws';
const exampleFile = (e: Example) => ({ name: nameOf(e), source: e.source });
const latest = () => state.transactions.filter((t) => t.position <= state.cursor).at(-1);
const fresh = (mode: Mode): Draft => ({
  name: 'local-' + (session ? session.chains.length + 1 : 1),
  mode,
  log: '',
});
function persist(permanent = false) {
  $('#save-label').textContent = save(session, permanent)
    ? permanent
      ? 'Saved in browser'
      : 'Saved in tab'
    : 'Storage full · export';
}

function renderPanel() {
  const example = catalog.find((e) => e.source === file().source);
  readCall = panel(
    state,
    form,
    draft().mode,
    analysis?.description ?? example?.description,
    example,
    analysis?.error
  );
}
function renderBar() {
  $('#filebar').innerHTML = `
    <img src="${$('#main').dataset.source}" width="23" height="17" alt="">
    <select id="files" aria-label="Open files">${session.files.map((f, i) => option(i, f.name, i === session.current)).join('')}</select>
    <select id="examples" aria-label="Examples">
      <option value="">Examples</option>${catalog.map((e) => option(e.id, nameOf(e).slice(0, -4), false)).join('')}
    </select><button title="New file" aria-label="New file" data-act="new-file">+</button>`;
}
function display(source: File, line = 0) {
  const readonly = source !== file();
  if (shown !== source) {
    shown = source;
    editor.open(shown, source.source, readonly);
  }
  $('#origin').hidden = !readonly;
  if (readonly)
    $('#origin').innerHTML =
      'Deployed · ' + esc(source.name) + ' (read only) ' + button('draft', 'Back to draft');
  editor.highlight(line);
}
const snapshots = new Map<string, File>();
function traceView() {
  const scroller = $('#trace .st-body');
  const top = scroller?.scrollTop || 0;
  const focus = document.activeElement as HTMLElement;
  const restoreFocus = $('#trace').contains(focus) && focus.matches('button,input,select');
  trace(state, draft().mode, receipt, step, !!playback);
  if (restoreFocus) {
    const control = focus.id ? $('#' + focus.id) : $('#trace [data-act="' + focus.dataset.act + '"]');
    (control?.matches(':disabled') ? $('#step') : control)?.focus({ preventScroll: true });
  }
  if (scroller && $('#trace .st-body')) $('#trace .st-body').scrollTop = top;
  const code = receipt && steppedCode(receipt, state, step);
  let source = file();
  if (code && code.original !== source.source) {
    if (!snapshots.has(code.original))
      snapshots.set(code.original, { name: code.name + '.cws', source: code.original });
    source = snapshots.get(code.original)!;
  }
  display(source, receipt?.trace[step]?.span.line ?? 0);
}
function stop() {
  clearInterval(playback);
  playback = 0;
}
function review(r: Receipt | undefined) {
  stop();
  receipt = r;
  step = Math.max(0, (receipt?.trace.length ?? 0) - 1);
  const scroller = $('#trace .st-body');
  if (scroller) scroller.scrollTop = 0;
  traceView();
  timeline(draft(), state, false, r?.id);
}

function move(index: number, auto = false) {
  if (!receipt?.trace.length) return;
  const end = receipt.trace.length - 1;
  if (!auto || index >= end) stop();
  step = Math.max(0, Math.min(end, index));
  traceView();
}

function editCurrent(editing = false) {
  stop();
  receipt = undefined;
  if (!editing) display(file());
  form.kind = 'instantiate';
  trace(state, draft().mode, undefined, 0, false);
  $('#trace').innerHTML = `<div class="st-bar">Deployment</div>
    <div class="st-preflight"><h2>${esc(file().name)}</h2>
    <p>Deployment gives this version its own address and storage. Existing contracts keep their code and balances.</p>
    <p>Each file compiles separately. TerraSwap includes its shared types.</p>
    ${latest() ? button('last', 'Return to last transaction') : ''}</div>`;
  renderPanel();
  timeline(draft(), state, false);
}
function choose(source: File) {
  let index = session.files.findIndex((f) => f.source === source.source);
  if (index < 0) {
    const base = source.name.replace(/\.cws$/, '');
    let n = 1;
    while (session.files.some((f) => f.name === source.name)) source.name = base + '-' + ++n + '.cws';
    index = session.files.push(source) - 1;
  }
  session.current = index;
  renderBar();
  editCurrent();
  persist();
}
function showPipeline(enabled: boolean) {
  stop();
  pipeline = enabled;
  $('#workspace').classList.toggle('st-pipeline', pipeline);
  $('#pipeline').hidden = !enabled;
  $('#panel').hidden = $('#trace').hidden = $('#timeline').hidden = enabled;
  $('#pipeline-link').setAttribute('aria-current', enabled ? 'page' : 'false');
  $('#visual').setAttribute('aria-current', enabled ? 'false' : 'page');
  if (enabled) editor.select();
  else if (receipt) traceView();
  else display(file());
}

function renderChains() {
  $('#chains').innerHTML = `<select id="chain" aria-label="Chain">
    ${session.chains.map((c, i) => option(i, c.name, i === session.selected)).join('')}</select>
    ${blockLink(state.block.height)}
    <select id="mode" aria-label="Execution mode" title="Replay this chain on a copy">
      ${Object.entries(modes)
        .map(([mode, label]) => option(mode, label, draft().mode === mode))
        .join('')}
    </select>
    ${button('new-chain', '+ Chain')}`;
}
function render(initial = false) {
  renderChains();
  $('#workspace').hidden = explorer;
  $('#ledger').hidden = !explorer;
  $('#desk').hidden = true;
  if (explorer) {
    $('#desk').hidden = false;
    ledger(state, catalog);
    timeline(draft(), state, true);
  } else {
    const tx =
      initial && params.has('tx')
        ? state.transactions.find((t) => t.id === Number(params.get('tx')) && t.position <= state.cursor)
        : latest();
    const target = (initial && params.get('address')) || (tx && addrOf(tx));
    const instance = state.contracts.find((c) => c.address === target) ?? state.contracts.at(-1);
    form.address = instance?.address ?? '';
    form.kind = instance ? 'exec' : 'instantiate';
    form.handler = '';
    renderBar();
    $('#desk').hidden = false;
    if (initial && params.has('code') && state.codes.some((c) => c.codeId === Number(params.get('code')))) {
      const code = state.codes.find((c) => c.codeId === Number(params.get('code')));
      if (code) choose({ name: code.name + '.cws', source: code.original });
    } else if (initial && params.has('address') && instance) {
      const code = state.codes.find((c) => c.codeId === instance.codeId)!;
      choose({ name: code.name + '.cws', source: code.original });
      form.kind = 'exec';
      review(
        state.transactions.filter((t) => t.position <= state.cursor && t.address === instance.address).at(-1)
      );
    } else if (
      initial &&
      file().source !== state.codes.find((c) => c.codeId === instance?.codeId)?.original &&
      !params.has('tx')
    )
      editCurrent();
    else review(tx);
    renderPanel();
    showPipeline(pipeline);
  }
  persist();
}

async function boot() {
  catalog = await ask<Example[]>({ type: 'catalog' });
  const hash = location.hash;
  try {
    const stored = hash.startsWith('#session=') ? await unpack(hash.slice(9)) : saved();
    if (stored) session = await restore(stored);
  } catch (e) {
    notify('Could not open that session. ' + String(e));
    const fallback = saved();
    if (fallback && hash) session = await restore(fallback);
  }
  if (!session) {
    const draft = fresh('interpreter');
    draft.log = (await simulate(draft, { starter: true })).log;
    session = {
      version: 1,
      files: catalog.slice(0, 2).map(exampleFile),
      current: 0,
      chains: [draft],
      selected: 0,
    };
  }
  state = await simulate(draft());
  $('#boot').hidden = true;
  if (!explorer) {
    editor = createEditor(
      (text) => {
        file().source = text;
        if (receipt || form.kind !== 'instantiate') editCurrent(true);
        persist();
      },
      (result) => {
        analysis = result;
        if (form.kind === 'instantiate' && shown === file()) renderPanel();
      }
    );
  }
  render(true);
  if (!explorer && hash.startsWith('#code='))
    choose({ name: 'Shared.cws', source: decodeURIComponent(hash.slice(6)) });
  if (hash) history.replaceState(null, '', location.pathname + location.search);
}
function cleanRoute() {
  history.replaceState(null, '', location.pathname);
}
async function switchChain(index: number, extra?: Draft) {
  const result = await simulate(extra ?? session.chains[index]);
  if (extra) session.chains.push(extra);
  session.selected = index;
  state = result;
  draft().log = state.log;
  cleanRoute();
  render();
}
async function rewind(position: number) {
  state = await simulate(draft(), { position });
  draft().log = state.log;
  cleanRoute();
  render();
}

function sessionMenu() {
  showDialog(
    'CWFiddle session',
    `
    <p>The active session stays in this tab. A browser save also opens in new tabs on this device.</p>
    ${button('save', 'Save in browser')}${button('load', 'Restore browser save')}
    ${button('export', 'Export JSON')}${button('import', 'Import JSON')}
    <p>Import and restore replace this tab’s session. The JSON includes all files and chains.</p>
    <h3>Keyboard shortcuts</h3><p>Left and right step through the trace outside the editor. F8 jumps to a diagnostic in the editor. Ctrl + Enter checks the source.</p>`
  );
}
function normalize(value: any): any {
  if (Array.isArray(value)) return value.map(normalize);
  return value && typeof value === 'object'
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, normalize(value[k])])
      )
    : value;
}
async function submit(compare = false) {
  if (!$<HTMLFormElement>('#call').reportValidity()) return;
  $('#form-error').textContent = '';
  const call = readCall(file().source);
  if (compare) {
    const [a, b] = await ask<unknown[]>({ type: 'compare', draft: draft(), call });
    const same = JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
    showDialog(
      'Interpreter and Wasm results',
      `
      <p>Each engine replayed a copy of this chain and ran the same message. The current block stays unchanged.</p>
      <b class="${same ? 'ok' : 'st-error'}">${same ? 'Results match' : 'Results differ'}</b>
      <p>Comparison covers the result, storage and bank balances.</p>
      <div class="st-comparison"><div>Interpreter${json(a)}</div><div>Release Wasm${json(b)}</div></div>`
    );
    return;
  }
  state = await simulate(draft(), { call });
  draft().log = state.log;
  const tx = latest();
  if (call.kind !== 'query') cleanRoute();
  if (call.kind === 'instantiate' && tx?.ok) {
    form.address = tx.address;
    form.kind = 'exec';
    form.handler =
      state.contracts.find((c) => c.address === tx.address)?.name === 'TerraswapFactory' ? 'create_pair' : '';
  }
  if (call.kind === 'exec' && tx?.ok && form.handler === 'create_pair') {
    const pair = state.contracts.filter((c) => c.name === 'TerraswapPair').at(-1);
    if (pair) {
      form.address = pair.address;
      form.handler = 'provide_liquidity';
    }
  } else if (call.kind === 'exec' && tx?.ok && form.handler === 'provide_liquidity') form.handler = 'swap';
  renderChains();
  review(state.query ? { ...state.query, kind: 'query', msg: call.msg, sender: '', funds: [] } : tx);
  if (call.kind === 'instantiate' || (form.handler !== Object.keys(call.msg)[0] && call.kind === 'exec'))
    renderPanel();
  else balances(state);
  persist();
  if (matchMedia('(max-width:800px)').matches) {
    const trace = $('#trace').getBoundingClientRect();
    window.scrollBy({ top: trace.top - 260 });
  }
}

async function perform(act: string, value: string) {
  switch (act) {
    case 'session':
      return sessionMenu();
    case 'close':
      return modal.close();
    case 'save':
      persist(true);
      return modal.close();
    case 'load': {
      modal.close();
      const text = saved(true);
      if (!text) throw Error('No browser save on this device.');
      return replace(text);
    }
    case 'export': {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(session)], { type: 'application/json' }));
      a.download = 'cwscript-session.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      return modal.close();
    }
    case 'import':
      modal.close();
      return $('#upload').click();
    case 'share': {
      const url = await share(session);
      showDialog(
        'Share session',
        `<p>This URL contains all files and chain histories. Anyone with the link can open a copy.</p>
        <input aria-label="Session URL" readonly value="${esc(url)}">${button('copy-link', 'Copy URL')}`
      );
      $('#session input').focus();
      return $<HTMLInputElement>('#session input').select();
    }
    case 'copy-link': {
      const input = $<HTMLInputElement>('#session input');
      input.select();
      try {
        await navigator.clipboard.writeText(input.value);
        $('#session button[data-act=copy-link]').textContent = 'Copied';
      } catch {
        input.focus();
        input.select();
      }
      return;
    }
    case 'new-file':
      return showDialog(
        'New CWScript file',
        '<form id="new-file"><label>File name<input required name="filename" maxlength="60" value="Contract' +
          (session.files.length + 1) +
          '.cws" pattern="[a-zA-Z][a-zA-Z0-9_]*(\\.cws)?"></label><button class="st-go">Create file</button></form>'
      );
    case 'new-chain':
      return showDialog(
        'New simulated chain',
        `
      <p>Each chain starts with funded test accounts for alice, bob and admin.</p>
      <form id="new-chain"><label>Name<input required name="name" maxlength="40" value="local-${session.chains.length + 1}"></label>
      <label>Execution mode<select name="mode">${Object.entries(modes)
        .map(([mode, label]) => option(mode, label, mode === draft().mode))
        .join('')}</select></label>
      <button class="st-go">Start chain</button></form>`
      );
    case 'new-interpreter':
      return switchChain(session.chains.length, fresh('interpreter'));
    case 'review':
      return review(state.transactions.find((t) => t.id === Number(value) && t.position <= state.cursor));
    case 'last':
      return review(latest());
    case 'draft':
      return editCurrent();
    case 'rewind':
      return rewind(state.transactions.find((t) => t.id === Number(value))!.position);
    case 'latest':
      return rewind(state.end);
    case 'branch': {
      const log = (await simulate(draft(), { branch: true })).log;
      return switchChain(session.chains.length, {
        ...draft(),
        log,
        name: draft().name + '-fork' + session.chains.length,
      });
    }
    case 'query':
    case 'exec':
    case 'instantiate':
      form.kind = act;
      form.handler = '';
      if (act === 'instantiate') return editCurrent();
      if (!receipt && latest()) review(latest());
      renderPanel();
      return;
    case 'compare':
      return submit(true);
    case 'pin':
    case 'unpin':
      draft().pin = act === 'pin' && receipt ? { address: receipt.address, msg: receipt.msg } : undefined;
      state = await simulate(draft());
      persist();
      return timeline(draft(), state, explorer, receipt?.id);
    case 'prev':
      return move(step - 1);
    case 'next':
      return move(step + 1);
    case 'play':
      if (playback) {
        stop();
        return traceView();
      }
      if (receipt && step >= receipt.trace.length - 1) step = 0;
      playback = window.setInterval(() => move(step + 1, true), 800);
      return traceView();
    case 'node':
    case 'model':
    case 'issue':
      return editor.jump(act, Number(value));
  }
}
async function replace(text: string) {
  const next = await restore(text);
  state = await simulate(next.chains[next.selected]);
  session = next;
  cleanRoute();
  render(true);
}
async function changed(el: HTMLInputElement | HTMLSelectElement) {
  const value = el.value;
  switch (el.id) {
    case 'examples':
      if (value) choose(exampleFile(catalog.find((e) => e.id === value)!));
      return;
    case 'files':
      session.current = Number(value);
      editCurrent();
      persist();
      return;
    case 'chain':
      return switchChain(Number(value));
    case 'mode': {
      // Always replay the selected history. A previous copy in the other
      // mode may since have advanced, rewound or branched independently.
      const deploying = !explorer && form.kind === 'instantiate';
      const base = draft().name + '-' + value;
      let name = base,
        index = 1;
      while (session.chains.some((c) => c.name === name)) name = base + '-' + ++index;
      await switchChain(session.chains.length, { ...draft(), mode: value as Mode, name });
      if (deploying) editCurrent();
      return;
    }
    case 'target':
      form.address = value;
      form.handler = '';
      renderPanel();
      return;
    case 'method':
      form.handler = value;
      renderPanel();
      return;
    case 'denom':
      return balances(state);
    case 'sender':
      form.sender = value;
      for (const row of document.querySelectorAll('.st-wallet .st-row'))
        row.classList.toggle('chosen', row.querySelector('a')?.textContent === value);
      return;
    case 'past':
      return rewind(state.transactions[Number(value)].position);
    case 'step':
      return move(Number(value) - 1);
    case 'calls':
      return move(Number(value));
    case 'upload': {
      const upload = el as HTMLInputElement;
      const file = upload.files?.[0];
      upload.value = '';
      if (file) await replace(await file.text());
    }
  }
}
async function guard(fn: () => unknown, control?: HTMLElement) {
  if (busy) return;
  busy = true;
  $('#desk').setAttribute('aria-busy', 'true');
  notify();
  const id = control?.id;
  const act = control?.dataset.act;
  const selector = id ? '#' + id : act ? '[data-act="' + act + '"]' : '';
  const focused = document.activeElement === control;
  try {
    await fn();
    if (focused && selector && !control?.isConnected && document.activeElement === document.body)
      $(selector)?.focus({ preventScroll: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (control?.closest('#call') && $('#form-error')) $('#form-error').textContent = message;
    else notify(message);
    if (session && state) renderChains();
  } finally {
    busy = false;
    $('#desk').removeAttribute('aria-busy');
  }
}
$('#main').addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (target) {
    e.preventDefault();
    void guard(() => perform(target.dataset.act!, target.dataset.value ?? ''), target);
  }
});
$('#main').addEventListener('submit', (e) => {
  e.preventDefault();
  const target = e.target as HTMLFormElement;
  const data = new FormData(target);
  void guard(async () => {
    if (target.id === 'new-file') {
      modal.close();
      const name = String(data.get('filename')).replace(/\.cws$/, '');
      choose({
        name: name + '.cws',
        source: 'contract ' + name + ' {\n  #instantiate() {}\n\n  exec #run() {\n  }\n}\n',
      });
    } else if (target.id === 'new-chain') {
      modal.close();
      const name = String(data.get('name')).trim();
      if (!name || session.chains.some((c) => c.name === name))
        throw Error('Each chain needs a unique name.');
      await switchChain(session.chains.length, { ...fresh(data.get('mode') as Mode), name });
    } else if (target.id === 'call') await submit();
  }, target);
});
$('#main').addEventListener('change', (event) => {
  const el = event.target as HTMLInputElement;
  if (el.id) void guard(() => changed(el), el);
});
for (const id of ['visual', 'pipeline-link']) {
  const anchor = $<HTMLAnchorElement>('#' + id);
  if (explorer && id === 'pipeline-link') anchor.href = href('studio/?pipeline');
  if (!explorer)
    anchor.onclick = (e) => {
      e.preventDefault();
      showPipeline(id === 'pipeline-link');
    };
}
document.addEventListener('keydown', (e) => {
  if (
    explorer ||
    pipeline ||
    !receipt ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    document.querySelector('dialog[open]') ||
    (e.target as Element).closest('input,textarea,select,[contenteditable]')
  )
    return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    move(step + (e.key === 'ArrowLeft' ? -1 : 1));
  }
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
void guard(boot);
