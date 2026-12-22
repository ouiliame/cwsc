import { $, esc, json, addressLink, txLink, addrOf, txName, coins, option, link, explorerUrl } from './ui';
import type { Mode, Receipt, Snapshot, Transaction } from './types';

const glyphs = {
  sender: 'M8 11a5 5 0 1 0 0-10a5 5 0 1 0 0 10 M0 22v-3q0-5 8-5t8 5v3Z',
  contract: 'M0 0h12l6 6v16H0zM12 0v6h6M4 11h10M4 15h7',
  bank: 'M-2 7l11-7 11 7zM0 10h18M2 10v8m5-8v8m5-8v8m5-8v8M-1 21h20',
};

function map(r: Receipt, s: Snapshot, index: number, failed: boolean) {
  // Academy uses the same renderer with its own isolated chains.
  const interactive = !!document.querySelector('#main[data-page="studio"]');
  const step = r.trace[index];
  const from = r.sender || 'query';
  const root = addrOf(r) || 'deploy';
  const nodes = Array.from(new Set([from, root, ...r.trace.map((t) => t.address).filter(Boolean), 'bank']));
  const width = Math.max(388, nodes.length * 94);
  const x = (id: string) => 54 + (nodes.indexOf(id) * (width - 108)) / (nodes.length - 1);
  const active = step?.address || root;
  const prev = r.trace
    .slice(0, index)
    .reverse()
    .find((t) => t.address && t.address !== active)?.address;
  const outgoing = step?.messages.at(-1);
  const child = r.trace.slice(index + 1).find((t) => t.depth > step.depth && t.address !== active);
  const bank = outgoing?.kind === 'send' || outgoing?.kind === 'burn';
  const target = bank ? 'bank' : outgoing?.target || (outgoing ? child?.address : '');
  const src = target && nodes.includes(target) ? active : prev || from;
  const dst = target && nodes.includes(target) ? target : active;
  const direction = x(src) < x(dst) ? 1 : -1;
  const path =
    Math.abs(nodes.indexOf(src) - nodes.indexOf(dst)) > 1
      ? `M${x(src)},48 V26 H${x(dst)} V48`
      : `M${x(src) + direction * 24},72 H${x(dst) - direction * 24}`;
  const route = failed ? `M${x(active)},48 V19 H${x(from)} V48` : path;
  const title = failed ? 'Rollback' : outgoing ? outgoing.kind : '#' + (step?.handler || txName(r));
  return `<div class="st-diagram">
  <svg viewBox="0 0 ${width} 150" role="${interactive ? 'group' : 'img'}" aria-label="${esc(title + ' · ' + (failed ? active + ' to ' + from : src + ' to ' + dst))}">
    <path d="M54 72H${width - 54}" stroke="var(--dim)" fill="none" stroke-dasharray="3 5"/>
    ${r.funds.length && !failed ? `<path d="M54 48V15H${width - 54}V48" stroke="var(--cws-property)" fill="none" stroke-dasharray="3 3"/>` : ''}
    <path id="route" d="${route}" stroke="currentColor" fill="none" stroke-width="1.5"/>
    <rect class="st-packet" x="-5" y="-5" width="10" height="10" fill="currentColor">
      <animateMotion dur="1.9s" repeatCount="indefinite" path="${route}" keyPoints="0;1;1" keyTimes="0;0.76;1" calcMode="linear"/>
    </rect>
    ${nodes
      .map((id) => {
        const icon = id === from ? 'sender' : id === 'bank' ? 'bank' : 'contract';
        const label =
          s.contracts.find((c) => c.address === id)?.name.replace(/^Terraswap/, '') ??
          (id === 'bank' ? 'Bank' : id);
        const name = label.length > 12 ? label.slice(0, 11) + '…' : label;
        const sub =
          icon === 'contract'
            ? id
            : icon === 'sender'
              ? r.sender
                ? 'sender'
                : 'read only'
              : bank
                ? 'transfer'
                : 'balances';
        const node = `<g transform="translate(${x(id)} 72)" class="${id === active ? 'st-active' : ''}">
        <rect x="-24" y="-24" width="48" height="48" stroke="currentColor" fill="var(--paper)"/>
        <path d="${glyphs[icon]}" fill="none" stroke="currentColor" stroke-width="1.6" transform="translate(-9 -11)"/>
        <text y="47">${esc(name)}</text> <text y="63" class="st-sub">${esc(sub)}</text></g>`;
        if (
          !interactive ||
          (!s.accounts.some((a) => a.address === id) && !s.contracts.some((c) => c.address === id))
        )
          return node;
        return `<a href="${explorerUrl('address', id)}" aria-label="${esc(name)} ${esc(sub)} · Inspect ${esc(id)}">${node}</a>`;
      })
      .join('')}
  </svg></div>`;
}

function diff(before: unknown, after: unknown, title: string) {
  const value = (v: unknown) => (v == null ? '∅' : esc(JSON.stringify(v)));
  const wide = value(before).length + value(after).length > 24 || title.length > 22;
  return `<div class="st-diff ${wide ? 'st-wide' : ''}"><span>${title}</span><del>${value(before)}</del><span aria-label="becomes">→</span><ins class="${/^\d{1,6}$/.test(String(after)) ? 'st-number' : ''}">${value(after)}</ins></div>`;
}

export function steppedCode(r: Receipt, s: Snapshot, index: number) {
  const address = r.trace[index]?.address || addrOf(r);
  const stored = s.contracts.find((c) => c.address === address)?.codeId;
  const projected = r.trace
    .slice(0, index)
    .reverse()
    .flatMap((t) => t.messages)
    .find((m) => m.kind === 'instantiate')?.codeId;
  const attempted =
    r.id && r.kind === 'instantiate'
      ? JSON.parse(s.log).actions[(r as Transaction).position - 1]?.message?.codeId
      : undefined;
  const codeId = stored ?? (address === addrOf(r) ? attempted : projected);
  return s.codes.find((c) => c.codeId === codeId);
}

export function trace(s: Snapshot, mode: Mode, r: Receipt | undefined, index: number, playing: boolean) {
  const pane = $('#trace');
  if (!r) {
    pane.innerHTML =
      '<div class="st-bar">Transaction trace</div><p>A deployment creates the first address and records its initial state here.</p>';
    return;
  }
  const step = r.trace[index];
  const end = index === r.trace.length - 1;
  const rollback = step?.kind === 'rollback' || (!r.ok && (end || !step));
  const current = step?.address || addrOf(r);
  const contract = s.contracts.find((c) => c.address === current);
  const title = step?.handler || txName(r);
  const changes = step?.diff ?? [];
  const messages = r.trace.slice(0, index + 1).flatMap((t) => t.messages);
  const events = end && r.ok ? r.events : r.trace.slice(0, index + 1).flatMap((t) => t.events);
  const locals = Object.entries(step?.locals ?? {});
  const steps = r.trace.length;
  const line = step?.span.line;
  const calls = r.trace
    .map((t, i) => ({ t, i }))
    .filter(
      ({ t, i }) =>
        !i ||
        r.trace[i - 1].handler !== t.handler ||
        r.trace[i - 1].address !== t.address ||
        r.trace[i - 1].depth !== t.depth
    );
  const label = rollback
    ? 'Rolled back'
    : step?.error
      ? 'Error'
      : end
        ? r.kind === 'query'
          ? 'Read only'
          : 'Committed'
        : 'In progress';
  const value = step?.kind
    .replace(/(Stmt|Defn)$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  const context = !step
    ? 'The call stopped before the handler ran.'
    : rollback
      ? 'The chain restored the previous storage and balances.'
      : mode === 'wasm'
        ? 'Wasm records one step per entry point.'
        : step.error
          ? ''
          : changes.length
            ? 'This line writes to contract storage.'
            : step.messages.length
              ? 'The contract queues a message for the chain.'
              : value === 'if'
                ? 'The condition determines which statements run next.'
                : value === 'return'
                  ? 'The handler returns a value to the caller.'
                  : step.kind.endsWith('Defn')
                    ? 'The handler receives the message arguments.'
                    : value === 'emit'
                      ? 'The contract adds an event to the response.'
                      : value?.startsWith('let')
                        ? 'This statement binds a local value for the rest of the block.'
                        : value;
  pane.classList.toggle('st-failed', rollback);
  pane.innerHTML = `
    <div class="st-bar"><b>${r.id ? txLink(r.id) : 'Query'} <span> / </span> #${esc(txName(r))}</b>
      <span class="${rollback || step?.error ? 'st-error' : end ? 'ok' : ''}">${label}</span></div>
    <div class="st-body">
    ${map(r, s, index, rollback)}
    <div class="st-travel">${r.sender ? addressLink(r.sender) : 'Read'} → ${addrOf(r) ? addressLink(addrOf(r)) : 'deployment'} <span>${r.funds.length ? coins(r.funds) : 'No funds'}</span></div>
    ${
      steps
        ? `<div class="st-stepper">
      <button data-act="prev" aria-label="Previous step" title="Previous step (←)" ${index === 0 ? 'disabled' : ''}>‹</button>
      <button data-act="play" aria-label="${playing ? 'Pause' : 'Play trace'}" ${steps < 2 ? 'disabled' : ''}>${playing ? 'Ⅱ' : '▶'}</button>
      <button data-act="next" aria-label="Next step" title="Next step (→)" ${end ? 'disabled' : ''}>›</button>
      <input type="range" id="step" aria-label="Trace step" min="1" max="${steps}" value="${index + 1}" ${steps === 1 ? 'disabled' : ''}>
      <span>${index + 1} / ${steps}</span></div>`
        : ''
    }
    ${
      calls.length > 1
        ? `<label class="st-group">Calls<select id="calls">${calls
            .map(({ t, i }, n) =>
              option(
                i,
                '· '.repeat(t.depth) + t.address + ' #' + t.handler + ' · L' + t.span.line,
                i <= index && (calls[n + 1]?.i ?? steps) > index
              )
            )
            .join('')}</select></label>`
        : ''
    }
    <div class="st-point" aria-live="polite">
      <div class="st-row"><b>${current && current !== addrOf(r) && contract ? addressLink(current) + ' · ' : ''}${line ? 'L' + line + ' · ' : ''}#${esc(title)}</b><span>Depth ${step?.depth ?? 0}</span></div>
      ${context ? '<p>' + esc(context) + '</p>' : ''}
      ${r.error && (step?.error || end || !step) ? '<div class="st-error">' + esc(r.error) + '</div>' : ''}
      ${r.kind === 'query' && r.ok ? '<div class="st-answer">Query result <strong>' + esc(JSON.stringify(r.data)) + '</strong></div><button data-act="pin">Pin query to history</button>' : ''}
    </div>
    <div class="st-group"><h3>${rollback ? 'Rollback diff' : 'State diff'}</h3>
      ${changes.map((d) => diff(d.before, d.after, (d.address !== current ? addressLink(d.address) + '.' : '') + esc(d.path.join('.')))).join('') || '<span>' + (rollback ? 'No writes committed' : 'No writes on this step') + '</span>'}
    </div>
    <div class="st-group"><h3>Local variables</h3>
      ${locals.map(([k, v]) => `<div class="st-local"><span>${esc(k)}</span><b>${esc(JSON.stringify(v))}</b></div>`).join('') || (mode === 'wasm' ? 'Unavailable in Wasm' : 'No local variables')}
    </div>
    <details ${messages.length ? 'open' : ''}><summary>Messages · ${messages.length}</summary>
      ${messages.map((m) => `<div>${esc(m.kind)} → ${m.target ? addressLink(m.target) : m.codeId ? link('code', m.codeId, 'code ' + m.codeId) : 'bank'} · ${coins(m.funds)}${json(m.msg)}</div>`).join('') || 'No outgoing messages.'}
    </details>
    <details><summary>Events · ${events.length}</summary>${json(events)}</details>
    <details><summary>Input message</summary>${json(r.msg)}</details>
    </div>`;
}
