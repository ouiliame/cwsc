import type { Receipt } from './history';
import type { Trial } from './cases';

function format(value: string | null) {
  if (value == null) return 'Absent';
  if (!/^\d+(\.\d+)?$/.test(value)) return value;
  const [whole, fraction] = value.split('.');
  if (fraction?.length > 6) return '≈' + Number(value).toFixed(6);
  return BigInt(whole).toLocaleString('en-US') + (fraction ? '.' + fraction : '');
}

function setup(root: HTMLElement) {
  const result = root.querySelector<HTMLElement>('.case-result')!;
  const output = root.querySelector<HTMLElement>('.case-output')!;
  const buttons = root.querySelectorAll<HTMLButtonElement>('[data-trial]');
  const gallery = root.querySelector<HTMLAnchorElement>('[data-gallery]');
  let worker: Worker | undefined;
  function busy(active: boolean) {
    root.setAttribute('aria-busy', String(active));
    for (const button of buttons) button.disabled = active;
  }
  function failed() {
    output.hidden = true;
    worker?.terminate();
    worker = undefined;
    busy(false);
    result.textContent = 'The local replay could not finish. Select a transaction to retry.';
  }
  function show(tx: Receipt) {
    busy(false);
    result.textContent =
      'Block ' +
      tx.height +
      ' · Tx ' +
      tx.id +
      ' · ' +
      tx.sender +
      (tx.ok ? ' · Committed' : ' · Rolled back · ' + tx.error);
    const tbody = output.querySelector('tbody')!;
    tbody.replaceChildren();
    for (const [name, value] of Object.entries(tx.after)) {
      const row = tbody.insertRow();
      const title = document.createElement('th');
      title.scope = 'row';
      title.textContent = name;
      row.append(title);
      row.insertCell().textContent = format(tx.before[name]);
      const cell = row.insertCell();
      cell.textContent = format(value);
      if (value !== tx.before[name]) cell.className = 'changed';
    }
    output.querySelector('pre')!.textContent = tx.request;
    const raw = output.querySelector<HTMLElement>('.exact')!;
    const precise = Object.keys(tx.after).filter((key) =>
      [tx.before[key], tx.after[key]].some((n) => format(n).startsWith('≈')),
    );
    raw.hidden = !precise.length;
    raw.textContent = precise
      .map((key) => key + '\nBefore  ' + tx.before[key] + '\nAfter   ' + tx.after[key])
      .join('\n');
    const list = output.querySelector('ol')!;
    list.replaceChildren();
    for (const call of tx.calls) {
      const item = document.createElement('li');
      item.style.setProperty('--depth', String(call.depth));
      const label = document.createElement('small');
      label.textContent = call.address + ' · ' + call.kind;
      item.append(label, call.contract + '.' + call.handler);
      list.append(item);
    }
    output.hidden = false;
  }
  for (const button of buttons)
    button.addEventListener('click', () => {
      const trial: Trial = JSON.parse(button.dataset.trial!);
      for (const b of buttons) b.setAttribute('aria-pressed', String(b === button));
      if (gallery) {
        const target = new URL(gallery.href);
        target.searchParams.set('block', String(trial.step));
        for (const [key, value] of Object.entries(trial.controls ?? {}))
          target.searchParams.set('p.' + key, String(value));
        gallery.href = target.href;
      }
      if (button.dataset.receipt && (!trial.controls || button === buttons[0])) {
        show(JSON.parse(button.dataset.receipt));
        return;
      }
      busy(true);
      result.textContent = 'Running the contracts locally…';

      try {
        worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
        worker.onerror = failed;
        worker.onmessage = ({ data }) => (data.failure ? failed() : show(data));
        worker.postMessage({
          trial,
          url: new URL(root.dataset.url!, location.href).href,
          metrics: root.dataset.metrics && JSON.parse(root.dataset.metrics),
        });
      } catch {
        failed();
      }
    });
  buttons[0].click();
}

document.querySelectorAll<HTMLElement>('.case-run').forEach(setup);
