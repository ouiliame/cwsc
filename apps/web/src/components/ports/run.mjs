import { summarize } from './receipt.mjs';
// All source edits and simulation histories stay in this page. Workers are
// started on demand and a restart discards even a stalled interpreter.
const pretty = value => JSON.stringify(value, null, 2);
const element = (tag, text) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
};
const name = address => address[0].toUpperCase() + address.slice(1);
const actionLabel = id => id.replace(/^(query|exec)\//, '#').replace('mock/advance_clock','Advance 300 seconds');

function mount(root) {
  const { id, first, base } = root.dataset;
  const get = selector => root.querySelector(selector);
  const start = get('[data-start]'), restart = get('[data-restart]'), status = get('[data-status]');
  const scenarios = get('[data-scenario]'), position = get('input[type=range]');
  const editor = get('[data-editor]'), files = get('[data-file]'), program = get('[data-program]');
  const handler = get('[data-handler]'), sender = get('[data-sender]');
  const args = get('[data-input]'), funds = get('[data-funds]');
  let worker, timer, bundle, values, frames = [], actions, sources, selected = 0, active, generation = 0;
  function busy(pending) {
    if (pending) root.setAttribute('aria-busy', 'true');
    else root.removeAttribute('aria-busy');
    root.querySelectorAll('button,select,textarea,input').forEach(input => {
      if (input !== restart) input.disabled = pending;
    });
    if (!pending && frames.length) {
      get('[data-back]').disabled = active === 0;
      get('[data-next]').disabled = active === frames.length - 1;
    }
  }
  function fail(message) {
    clearTimeout(timer);
    busy(false);
    root.dataset.status = 'error';
    status.textContent = message;
  }
  function show(index) {
    active = index;
    const tx = frames[index];
    position.value = index + 1;
    if (bundle) {
      const params = new URLSearchParams({ scenario:bundle.scenario.id, block:position.value });
      for (const [key, value] of Object.entries(values)) params.set('p.' + key, value);
      get('[data-gallery]').href = base + 'simulate/?' + params;
    }
    get('[data-position]').textContent = 'Transaction ' + position.value + ' of ' + frames.length + ' · Block ' + tx.height;
    get('[data-back]').disabled = !index;
    get('[data-next]').disabled = index === frames.length - 1;
    [...get('[data-bars]').children].forEach((bar,i) => bar.setAttribute('aria-pressed', String(i === index)));
    get('[data-event]').textContent = name(tx.sender) + ' · ' + tx.label + '\n' + (tx.ok ? 'Accepted' : 'Rejected · ' + tx.error);
    const metrics = tx.values ?? {
      'Meeting day': tx.meeting ?? 'Unset',
      ...Object.fromEntries(tx.members.map(m => [name(m.addr) + ' · weight', m.weight])),
    };
    get('[data-readings]').replaceChildren(...Object.entries(metrics).map(([label, value]) => {
      const item = element('div', label);
      item.append(element('strong', value ?? 'Unavailable'));
      return item;
    }));
    if (tx.proposals) {
      get('[data-proposals]').replaceChildren(...tx.proposals.map(p => {
        const row = element('section');
        row.append(element('strong', p.id + '. ' + p.title + ' · ' + p.status),
          element('span','Block ' + p.start + ' · Eligible weight ' + p.total + ' · Yes ' + p.yes + ' · No ' + p.no));
        const bar = element('div');
        bar.className = 'pr-meter';
        for (const weight of [p.yes, p.no]) {
          const fill = element('span');
          fill.style.width = 100 * Number(weight) / Number(p.total) + '%';
          bar.append(fill);
        }
        row.append(bar);
        return row;
      }));
    }
    const { message, funds, events, writes } = tx;
    get('[data-receipt]').textContent = pretty({ message, funds, events, writes });
  }
  function choose() {
    const selected = actions.find(a => a.name === handler.value);
    args.value = pretty(selected.input);
    funds.value = pretty(selected.funds);
    args.scrollTop = funds.scrollTop = 0;
  }
  function receive({ data }) {
    if (data.problem) return fail(data.problem);
    clearTimeout(timer);
    root.dataset.status = data.ok === false ? 'rejected' : 'ok';
    status.textContent = '';
    if (data.frames) {
      frames = data.frames;
      position.max = frames.length;
      get('[data-history]').hidden = false;
      get('[data-bars]').replaceChildren(...frames.map((tx, i) => {
        const button = element('button');
        button.title = (i+1) + ' · ' + tx.label + (tx.ok ? '' : ' · Rejected');
        button.setAttribute('aria-label', button.title);
        button.toggleAttribute('data-failed', !tx.ok);
        button.onclick = () => show(i);
        return button;
      }));
      show(active ?? (bundle?.scenario.focus ?? (id === 'dao-dao' ? 1 : frames.length)) - 1);
    } else {
      get('[data-mock]').hidden = false;
      if (!actions || actions.map(a=>a.name).join() !== data.actions.map(a=>a.name).join()) {
        actions = data.actions;
        handler.replaceChildren(...actions.map(a => new Option(actionLabel(a.name), a.name)));
        handler.value = data.handler;
        sender.value = data.sender;
        choose();
      }
      status.textContent = (data.ok ? '' : 'Rejected · ') + data.result;
      get('[data-state]').textContent = [data.state, data.trace].filter(Boolean).join('\n\n');
      if (!sources) edit([id + '.cws'], [data.source]);
    }
    start.hidden = true;
    busy(false);
  }
  function edit(names, programs) {
    sources = programs;
    selected = 0;
    files.replaceChildren(...names.map((path, i) => new Option(path.split('/').pop(), i)));
    program.value = sources[0];
    editor.hidden = false;
  }
  function run(request) {
    root.dataset.status = 'running';
    busy(true);
    status.textContent = 'Running locally…';
    if (!worker) {
      worker = new Worker(root.dataset.worker, { type:'module' });
      worker.onmessage = receive;
      worker.onerror = () => fail('The local interpreter could not start. Restart to retry.');
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      worker.terminate();
      worker = undefined;
      fail('The interpreter timed out. Restart to restore the example.');
    }, 60000);
    worker.postMessage(request);
  }
  async function launch() {
    const version = ++generation;
    worker?.terminate();
    clearTimeout(timer);
    worker = actions = sources = active = bundle = undefined;
    frames = [];
    restart.hidden = false;
    for (const panel of root.querySelectorAll('[data-history],[data-mock],[data-editor]')) panel.hidden = true;
    if (first) return run({ id, first });
    const scenario = scenarios?.value ?? start.dataset.scenarioId;
    const dao = id === 'dao-dao';
    busy(true);
    status.textContent = 'Loading the local example…';
    try {
      const response = await fetch(base + (dao ? 'ports/dao-dao' : 'simulate/' + scenario) + '.json');
      if (!response.ok) throw Error('Cannot load the simulation. Restart to retry.');
      const data = await response.json();
      if (generation !== version) return;
      if (dao) {
        const recorded = await fetch(base + 'generated/dao-dao.history.json');
        if (!recorded.ok) throw Error('Could not load the DAO history.');
        const history = await recorded.json();
        if (generation !== version) return;
        receive({ data: history });
        // The download works even in browsers without session compression.
        try {
          const { share } = await import('../studio/session');
          const hash = (await share(data)).split('#session=')[1];
          if (hash && version === generation) {
            const studio = get('[data-studio]');
            studio.href = base + 'studio/#session=' + hash;
            studio.hidden = false;
          }
        } catch {
          get('[data-studio]').hidden = true;
        }
        return;
      }
      const history = data.history;
      bundle = { scenario: data.scenario, sources: data.sources };
      get('[data-gallery]').textContent = 'Full visualizer';
      edit(bundle.scenario.sources, bundle.sources);
      values = {};
      get('[data-parameters]').replaceChildren(...Object.entries(bundle.scenario.parameters ?? {}).map(([key, p]) => {
        const label = element('label',p.label);
        const field = element('input');
        values[key] = p.value;
        Object.assign(field,{ type:'number', min:p.min, max:p.max, step:p.step, value:p.value });
        field.required = true;
        field.onchange = () => {
          if (!field.reportValidity()) { field.value = values[key]; return; }
          values[key] = field.valueAsNumber;
          run({ bundle, values });
        };
        label.append(field);
        return label;
      }));
      receive({ data: { frames: summarize(history.frames, bundle.scenario) } });
    } catch (error) {
      if (version === generation) fail(error.message);
    }
  }
  start.onclick = restart.onclick = launch;
  if (scenarios) scenarios.onchange = () => {
    get('[data-gallery]').href = base + 'simulate/?scenario=' + scenarios.value;
    if (worker || frames.length) launch();
  };
  if (position) {
    void launch();
    position.oninput = () => show(position.valueAsNumber - 1);
    get('[data-back]').onclick = () => show(active - 1);
    get('[data-next]').onclick = () => show(active + 1);
  }
  if (editor) {
    files.onchange = () => {
      sources[selected] = program.value;
      selected = Number(files.value);
      program.value = sources[selected];
    };
    get('[data-apply]').onclick = () => {
      sources[selected] = program.value;
      if (first) send({ id, source: sources[0], first });
      else {
        get('[data-gallery]').textContent = 'Full visualizer with original source';
        run({ bundle, values });
      }
    };
  }
  function send(request) {
    let input, coins;
    try {
      input = JSON.parse(args.value);
      coins = JSON.parse(funds.value);
    } catch {
      return fail('Check the JSON in arguments and attached funds.');
    }
    if (!Array.isArray(coins)) return fail('Enter attached funds as a JSON array. Use [] for no payment.');
    run({ ...request, action:[handler.value, sender.value, input, coins] });
  }
  if (handler) {
    handler.onchange = choose;
    get('[data-send]').onclick = () => send({});
  }
}
document.querySelectorAll('.port-run').forEach(mount);
