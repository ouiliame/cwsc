import { $, coins, esc } from '../studio/ui';
import { trace, steppedCode } from '../studio/trace';
import type { Receipt as Call, Snapshot } from '../studio/types';
import type { Step } from '@cwscript/academy';
import type { Receipt } from './checks.worker';

const value = (v: unknown) => v == null ? 'unset' : esc(JSON.stringify(v));
const pair = (label: string, content: string) =>
  `<div class="ac-pair ${label === 'Expected' ? 'ac-expected' : ''}"><span>${esc(label)}</span><code>${content}</code></div>`;

function card(s: Step, r: Receipt, i: number, expanded: boolean, chain: Snapshot, prior: number) {
  const { result, changes, actual, expected, passed } = r;
  const kind = 'execute' in s ? 'Execute' : 'query' in s ? 'Query' : 'instantiate' in s ? 'Instantiate' : 'Balance';
  const name = 'balance' in s ? s.denom : 'instantiate' in s
    ? chain.contracts.find(c => c.address === result?.address)?.name ?? s.instantiate : Object.keys(s.msg)[0];
  const address = 'balance' in s ? s.balance : 'execute' in s ? s.execute : 'query' in s ? s.query : result?.address;
  const route = 'sender' in s ? esc(s.sender) + ' → ' + esc(address || name) : esc(address);
  const input = 'msg' in s ? pair('Message', value(s.msg)) : '';
  const funds = 'funds' in s && s.funds?.length ? pair('Funds', coins(s.funds)) : '';
  const event = 'event' in s.expect && s.expect.event;
  const outcome = event ? event.type : 'balance' in s ? s.denom : 'query' in s ? 'Returned' : 'Result';
  const outgoing = result?.messages.map(m => pair(m.kind + ' → ' + (m.target || 'bank'),
    [value(m.msg), m.funds.length ? coins(m.funds) : ''].filter(Boolean).join(' · '))).join('') ?? '';
  const state = changes.map(c =>
    pair(c.key, `<span>${value(c.before)}</span> → <b>${value(c.after)}</b>`)).join('');
  const note = !result ? '' : result.ok ? ('query' in s ? 'Read only' : 'No change') : ('query' in s ? 'Read failed' : 'Rolled back');
  const detail = `<div class="ac-io">
    ${pair('sender' in s ? 'Route' : 'Address', route)}${input}${funds}
    ${pair(outcome, esc(actual))}${passed ? '' : pair('Expected', esc(expected))}
    ${outgoing}
    ${state ? '<h4>State changes</h4>' + state : note ? pair('State', note) : ''}
    ${result?.trace.length ? `<button data-trace="${i}" aria-haspopup="dialog">View trace <span>→</span></button>` : ''}
    ${prior >= 0 ? `<button data-trace="${prior}" aria-haspopup="dialog">Trace step ${prior + 1} <span>→</span></button>` : ''}
  </div>`;
  return `<details class="ac-receipt" data-pass="${passed}" ${expanded ? 'open' : ''}>
    <summary><span class="ac-verdict" aria-label="${passed ? 'Passed' : 'Mismatch'}">${passed ? '✓' : '×'}</span>
      <span>${i + 1}. ${kind} <b>${esc(name)}</b></span><span class="ac-chevron"></span>
    </summary>${detail}
  </details>`;
}

export function display(steps: Step[], receipts: Receipt[], chain: Snapshot) {
  const pane = $('#receipts');
  const failed = receipts.findIndex(r => !r.passed);
  const selected = failed < 0 ? steps.findIndex(s => !('instantiate' in s)) : failed;
  let previous = -1;
  pane.innerHTML = receipts.map((r, i) => {
    const read = 'balance' in steps[i] || 'query' in steps[i];
    const prior = read && !r.passed && steps.length > 2 ? previous : -1;
    if (!read && r.result?.trace.length) previous = i;
    return card(steps[i], r, i, i === selected || receipts.length <= 2, chain, prior);
  }).join('');
  pane.scrollTop = 0;
  const first = pane.querySelector<HTMLDetailsElement>('[data-pass="false"]');
  const jump = $('#first-error');
  jump.hidden = !first || receipts.length <= 2;
  jump.onclick = () => {
    if (!first) return;
    first.open = true;
    first.querySelector('summary')!.focus({ preventScroll: true });
    pane.scrollTop = first.offsetTop;
  };
  if (first && first.offsetTop + first.offsetHeight > pane.clientHeight) {
    pane.scrollTop = Math.min(first.offsetTop, first.offsetTop + first.offsetHeight - pane.clientHeight);
  }
  for (const button of pane.querySelectorAll<HTMLButtonElement>('[data-trace]')) {
    button.onclick = () => visualize(chain, receipts[Number(button.dataset.trace)].result!);
  }
}

// Studio's visualizer also links to the Explorer. A lesson has its own
// short-lived chain, so its addresses have no destination in a Studio session.
function visualize(chain: Snapshot, receipt: Call) {
  const dialog = $<HTMLDialogElement>('#visualizer');
  const pane = $('#trace');
  let index = 0;
  let timer = 0;
  const pause = () => { clearInterval(timer); timer = 0; };
  function render(at: number, focus?: string) {
    index = Math.max(0, Math.min(at, receipt.trace.length - 1));
    if (index === receipt.trace.length - 1) pause();
    const code = steppedCode(receipt, chain, index);
    const line = receipt.trace[index].span.line;
    $('#ac-line').textContent = code ? `${code.name}.cws · ${line}   ${code.source.split('\n')[line - 1]?.trim() ?? ''}` : '';
    trace(chain, 'interpreter', receipt, index, !!timer);
    pane.querySelectorAll('a').forEach(a => a.replaceWith(a.textContent ?? ''));
    pane.querySelector('[data-act="pin"]')?.remove();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) pane.querySelector('.st-packet')?.remove();
    if (focus) pane.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }
  pane.onclick = e => {
    const action = (e.target as Element).closest<HTMLElement>('button')?.dataset.act;
    if (!action) return;
    const playing = !!timer;
    pause();
    if (action === 'play' && !playing) {
      if (index === receipt.trace.length - 1) index = 0;
      timer = window.setInterval(() => render(index + 1, '[data-act="play"]'), 900);
    }
    render(index + (action === 'next' ? 1 : action === 'prev' ? -1 : 0), `[data-act="${action}"]`);
  };
  pane.oninput = e => {
    const control = e.target as HTMLInputElement;
    if (control.id === 'calls' || control.id === 'step') {
      pause();
      render(+control.value - Number(control.id === 'step'), '#' + control.id);
    }
  };
  dialog.onkeydown = e => {
    if ((e.target as Element).matches('select,input') || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    pause();
    render(index + (e.key === 'ArrowLeft' ? -1 : 1), '#step');
  };
  dialog.onclose = () => {
    pause();
    pane.onclick = pane.oninput = dialog.onkeydown = dialog.onclose = null;
    pane.replaceChildren();
  };
  render(0);
  dialog.showModal();
  dialog.scrollTop = 0;
}
