type Handler = { id: string; kind: string; label: string; args: unknown };
type View = { handlers: Handler[]; state: string; result: string; ok: boolean; trace: string };
type Reply = { key: number; version: number; error?: string; view?: View };
const editors = [...document.querySelectorAll<HTMLElement>('.fiddle')];
let worker: Worker | undefined;

function send(request: object) {
  if (!worker) {
    worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Reply>) =>
      editors[data.key].dispatchEvent(new CustomEvent('receipt', { detail: data }));
    worker.onerror = () => {
      worker?.terminate();
      worker = undefined;
      editors.forEach(root => root.dispatchEvent(new Event('offline')));
    };
  }
  worker.postMessage(request);
}

editors.forEach((root, key) => {
  const get = <T extends HTMLElement = HTMLElement>(css: string) => root.querySelector<T>(css)!;
  const input = get<HTMLTextAreaElement>('[data-source]');
  const original = input.value;
  const config = JSON.parse(root.dataset.config!);
  const sender = get<HTMLSelectElement>('.fd-line select');
  const studio = get<HTMLAnchorElement>('[data-base]');
  const buttons = get('.fd-buttons');
  const result = get('[data-result]');
  const trace = get('[data-trace]');
  const state = get('[data-state]');
  const pre = get('pre');
  const dialog = get<HTMLDialogElement>('dialog');
  const form = get<HTMLFormElement>('form');
  const choose = get<HTMLSelectElement>('[name=handler]');
  const args = get<HTMLTextAreaElement>('[name=args]');
  const funds = get<HTMLTextAreaElement>('[name=funds]');
  const alert = get('[role=alert]');
  const hint = get('.fd-foot span');
  const originalHint = hint.textContent;
  let initialized = false;
  let version = 0;
  let timer: number;
  let last = root.dataset.suggest!;
  let handlers: Handler[] = [];
  let defaults = structuredClone(config.args);
  let coins = structuredClone(config.funds);

  function updateLink() {
    studio.href = studio.dataset.base + encodeURIComponent(input.value);
    get('[data-copy]').dataset.copy = input.value;
    root.classList.toggle('changed', original !== input.value);
  }
  function refresh(action?: unknown[]) {
    clearTimeout(timer);
    root.setAttribute('aria-busy', 'true');
    result.textContent = 'Running…';
    send({ key, version: ++version, ...(!initialized && { source: input.value, config }), action });
    initialized = true;
  }
  function run(id: string) {
    last = id;
    refresh([id, sender.value, defaults[id], coins[id] ?? []]);
  }
  function error(message: string) {
    root.removeAttribute('aria-busy');
    root.dataset.status = 'error';
    result.textContent = message;
    initialized = false;
    state.textContent = 'No instance';
    trace.textContent = 'Check the source before the next call.';
  }
  root.addEventListener('offline', () => {
    if (initialized) error('Could not load the interpreter. Try again.');
  });
  root.addEventListener('receipt', event => {
    const reply: Reply = (event as CustomEvent).detail;
    if (reply.version !== version) return;
    if (!reply.view) return error(reply.error!);
    const view = reply.view;
    root.removeAttribute('aria-busy');
    root.dataset.status = view.ok ? 'ok' : 'failed';
    result.textContent = view.result;
    state.textContent = view.state;
    trace.textContent = view.trace;
    trace.scrollTop = trace.scrollHeight;
    handlers = view.handlers;
    const existing = [...buttons.querySelectorAll('button')];
    // Do not replace the focused control after each call.
    if (handlers.length !== existing.length || handlers.some((h,i) => h.id !== existing[i].dataset.id)) {
      buttons.replaceChildren(...handlers.map(h => {
        const button = document.createElement('button');
        button.textContent = h.label;
        button.dataset.id = h.id;
        button.title = h.kind + ' ' + JSON.stringify(h.args);
        button.classList.toggle('recommended', h.id === root.dataset.suggest);
        defaults[h.id] = h.args;
        return button;
      }));
    }
  });
  input.addEventListener('input', () => {
    updateLink();
    initialized = false;
    version++;
    root.removeAttribute('data-status');
    clearTimeout(timer);
    hint.textContent = 'Each edit starts a fresh instance.';
    timer = window.setTimeout(() => refresh(), 350);
  });
  const sync = () => { pre.scrollTop = input.scrollTop; pre.scrollLeft = input.scrollLeft; };
  input.addEventListener('scroll', sync);
  const focusSource = () => {
    if (root.dataset.focus) input.scrollTop = (Number(root.dataset.focus) - 1) * parseFloat(getComputedStyle(input).lineHeight);
    sync();
  };
  pre.tabIndex = -1;
  pre.setAttribute('aria-hidden','true');
  focusSource();
  buttons.addEventListener('click', event => {
    const id = (event.target as HTMLElement).dataset.id;
    if (id) run(id);
  });
  get('.fd-restart').addEventListener('click', () => {
    initialized = false;
    sender.value = config.sender;
    input.value = original;
    defaults = structuredClone(config.args);
    coins = structuredClone(config.funds);
    last = root.dataset.suggest!;
    hint.textContent = originalHint;
    updateLink();
    focusSource();
    refresh();
  });
  function showArgs() {
    alert.textContent = '';
    const id = choose.value;
    args.value = JSON.stringify(defaults[id], null, 2);
    funds.value = JSON.stringify(coins[id] ?? []);
    funds.disabled = !/^(exec|instantiate)\//.test(id);
  }
  choose.onchange = showArgs;
  get('[data-inputs]').onclick = () => {
    choose.replaceChildren(...[...buttons.querySelectorAll('button')].map(b =>
      new Option(b.dataset.id!.replace('/', '  #'), b.dataset.id)));
    choose.value = last;
    if (!choose.value) choose.selectedIndex = 0;
    showArgs();
    dialog.showModal();
  };
  get('form button[type=button]').onclick = () => dialog.close();
  form.onsubmit = e => {
    e.preventDefault();
    try {
      const data = JSON.parse(args.value);
      const attached = JSON.parse(funds.value);
      if (!Array.isArray(attached)) throw Error('Funds must be an array.');
      defaults[choose.value] = data;
      coins[choose.value] = attached;
    } catch (err) {
      alert.textContent = String(err);
      return;
    }
    dialog.close();
    run(choose.value);
  };
});
