import { href } from '@/utils/site';
import { $, esc, link, txLink, blockLink, txName, addressLink, coins, button } from './ui';
import type { Snapshot, Draft, Example, Transaction } from './types';
import { modes, tools } from './config';

// A viewport resize can clamp the horizontal offset, even if the page
// returns to its original width. Anchor to the selected transaction.
let trackSize: ResizeObserver | undefined;

export function timeline(draft: Draft, s: Snapshot, explorer: boolean, cursor?: number) {
  const rewound = s.cursor < s.end;
  const txs = s.transactions;
  $('#timeline').innerHTML = `
    <div class="st-bar"><b>${explorer ? 'Block history' : 'Recent blocks'}</b>
      ${
        !explorer
          ? `<a href="${href('explorer/')}">Open ${tools.explorer} ↗</a>`
          : `<span>${modes[draft.mode]} · ${esc(draft.name)}</span>`
      }
    </div>
    ${
      txs.length
        ? `<div class="st-track">${txs
            .map(
              (tx) => `
      <button ${!explorer && tx.position > s.cursor ? 'disabled' : ''} data-act="${explorer ? 'rewind' : 'review'}" data-value="${tx.id}" class="${tx.ok ? '' : 'st-rejected'}"
        aria-pressed="${explorer ? s.cursor === tx.position : tx.id === cursor}">
        <small>Block ${tx.block.height} · Tx ${tx.id}</small>
        <span>#${esc(txName(tx))}${tx.ok ? '' : ' · reverted'}</span>
      </button>`
            )
            .join('')}</div>`
        : '<p>No transactions yet.</p>'
    }
    ${
      explorer && txs.length
        ? `<div class="st-history">
      <label>Block ${s.block.height}<input type="range" aria-label="Rewind to block" id="past" min="0" max="${txs.length - 1}" value="${txs.findIndex((t) => t.position === s.cursor)}"></label>
      ${button('latest', 'Return to latest')}${button('branch', 'Branch here')}
    </div>`
        : ''
    }
    ${
      rewound
        ? `<div class="st-caution">Block ${s.block.height} is read only. A branch keeps the original history.
      ${explorer ? '' : button('latest', 'Return to latest') + button('branch', 'Branch here')}</div>`
        : ''
    }
    ${draft.pin ? `<div class="st-pinned">Pinned · ${addressLink(draft.pin.address)} ${esc(JSON.stringify(draft.pin.msg))} → <b>${esc(s.pinned?.ok ? JSON.stringify(s.pinned.data) : s.pinned?.error)}</b> ${button('unpin', 'Unpin')}</div>` : ''}`;
  trackSize?.disconnect();
  const selected = $('#timeline .st-track [aria-pressed=true]');
  if (selected) {
    const track = selected.parentElement!;
    const reveal = () => {
      const start = selected.getBoundingClientRect().left - track.getBoundingClientRect().left;
      track.scrollBy({ left: start - (track.clientWidth - selected.offsetWidth) / 2, behavior: 'instant' });
    };
    reveal();
    trackSize = new ResizeObserver(reveal);
    trackSize.observe(track);
  }
}

function rows(txs: Transaction[]) {
  return (
    txs
      .slice()
      .reverse()
      .map(
        (tx) => `
    <div class="st-tx">
      ${blockLink(tx.block.height)} ${txLink(tx.id)}
      <span>${addressLink(tx.sender)} → ${tx.address ? addressLink(tx.address) : 'deploy'}</span>
      <span class="${tx.ok ? '' : 'st-error'}">#${esc(txName(tx))}${tx.ok ? '' : ' · ' + esc(tx.error)}</span>
    </div>`
      )
      .join('') || '<p>No transactions at this height.</p>'
  );
}

export function ledger(s: Snapshot, catalog: Example[]) {
  const addresses = new Set([...s.accounts, ...s.contracts].map((a) => a.address));
  // Keep JSON copyable. Only link complete values that resolve on this chain.
  function json(data: unknown) {
    const lines = JSON.stringify(data, null, 2).split('\n');
    return (
      '<pre>' +
      lines
        .map((line) => {
          const entry = /^(\s*(?:"(?:[^"\\]|\\.)*": )?)("[\w./-]+"|\d+)(,?)$/.exec(line);
          if (!entry) return esc(line);
          const [, key, value, comma] = entry;
          const id = value.replaceAll('"', '');
          if (value.startsWith('"') && addresses.has(id))
            return esc(key) + '"' + addressLink(id) + '"' + comma;
          if (/(?:codeId|code_id)": $/.test(key) && s.codes.some((c) => String(c.codeId) === id))
            return esc(key) + link('code', id, value) + comma;
          return esc(line);
        })
        .join('\n') +
      '</pre>'
    );
  }
  const params = new URLSearchParams(location.search);
  const id = Number(params.get('tx')),
    height = Number(params.get('block')),
    addr = params.get('address');
  const codeId = Number(params.get('code'));
  const applied = s.transactions.filter((t) => t.position <= s.cursor);
  const tx = applied.find((t) => t.id === id);
  const wallet = s.accounts.find((a) => a.address === addr);
  const instance = s.contracts.find((c) => c.address === addr);
  const code = s.codes.find((c) => c.codeId === codeId);
  const release = catalog.find((e) => e.id === code?.example);
  const related = applied.filter(
    (t) =>
      t.address === addr ||
      t.sender === addr ||
      t.trace.some((step) => step.address === addr || step.messages.some((m) => m.target === addr))
  );
  const storage = instance
    ? `
    <h3>Contract · ${esc(instance.name)}</h3>
    <div class="st-row">${link('code', instance.codeId, 'Code ' + instance.codeId)}
      <span>Creator ${addressLink(instance.creator)} · Admin ${instance.admin ? addressLink(instance.admin) : 'none'}</span></div>
    <h3>Storage at ${blockLink(s.block.height)}</h3>
    ${
      Object.entries(instance.state)
        .map(([k, v]) => `<div class="st-entry">${esc(k)}${json(v)}</div>`)
        .join('') || 'Empty storage'
    }
    <a class="st-link" href="${href('studio/')}?address=${encodeURIComponent(instance.address)}">Open contract in ${tools.studio} ↗</a>`
    : '';
  const detail = tx
    ? `
    <div class="st-bar"><b>Transaction ${id}</b>${blockLink(tx.block.height)}</div>
    <div class="st-detail">
    <div class="st-row"><span>${addressLink(tx.sender)} → ${tx.address ? addressLink(tx.address) : 'deploy'}</span>
      <b class="${tx.ok ? 'ok' : 'st-error'}">${tx.ok ? 'Committed' : 'Rolled back'}</b></div>
    <h3>#${esc(txName(tx))}</h3>
    ${tx.error ? '<div class="st-error">' + esc(tx.error) + '</div>' : ''}
    ${json(tx.msg)}
    <p>Funds · ${coins(tx.funds)}</p>
    <a class="st-link" href="${href('studio/')}?tx=${tx.id}">Step through this transaction ↗</a>
    <h3>Contract calls</h3>
    ${tx.trace
      .filter((step, i, a) => !i || step.address !== a[i - 1].address || step.handler !== a[i - 1].handler)
      .map(
        (step) =>
          `<div style="padding-left:${step.depth * 10}px">${addressLink(step.address)} #${esc(step.handler)}</div>`
      )
      .join('')}
    <details open><summary>State changes</summary>${json(tx.trace.flatMap((t) => t.diff))}</details>
    <details><summary>Messages</summary>${json(tx.messages)}</details>
    <details><summary>Events</summary>${json(tx.events)}</details></div>`
    : addr
      ? `<div class="st-bar"><b>${esc(addr)}</b><span>${blockLink(s.block.height)}</span></div>
      <div class="st-detail"><h3>Bank balances</h3>${coins(wallet?.balances ?? [])}
      ${!wallet && !instance ? '<p>This address does not exist at the selected block.</p>' : ''}
      ${storage}</div><div class="st-bar">Transactions</div>${rows(related)}`
      : code
        ? `<div class="st-bar">Code ${code.codeId} · ${esc(code.name)}</div>
      <div class="st-detail">${release ? '<p>Release SHA-256 · ' + esc(release.sha256) + '</p>' : 'Interpreter source'}
      <h3>Contract instances</h3>${s.contracts
        .filter((c) => c.codeId === codeId)
        .map((c) => addressLink(c.address))
        .join(' · ')}
      <p><a class="st-link" href="${href('studio/')}?code=${codeId}">View source and generated Rust ↗</a></p>
      <pre>${esc(code.original)}</pre></div>`
        : height
          ? `<div class="st-bar">Block ${height}<span>Transactions</span></div>${rows(applied.filter((t) => t.block.height === height))}`
          : `<div class="st-bar">Transactions<span>Through block ${s.block.height}</span></div>${rows(applied)}`;
  $('#ledger').innerHTML =
    `<section><div class="st-bar"><a href="${href('explorer/')}">Chain overview</a><span>${esc(s.block.chainId)}</span></div>
    <h3>Contracts</h3>${s.contracts.map((c) => `<div class="st-row">${addressLink(c.address)}<span>${esc(c.name)}</span></div>`).join('') || '<p>No contracts.</p>'}
    <h3>Accounts</h3>${s.accounts
      .filter((a) => !s.contracts.some((c) => c.address === a.address))
      .map(
        (a) =>
          `<div class="st-row">${addressLink(a.address)}<span>${coins(a.balances.filter((c) => c.denom === 'uatom'))}</span></div>`
      )
      .join('')}
    <h3>Stored code</h3>${s.codes.map((c) => `<div class="st-row">${link('code', c.codeId, 'Code ' + c.codeId)}<span>${esc(c.name)}</span></div>`).join('')}
    <h3>Blocks</h3>${applied
      .slice()
      .reverse()
      .map((t) => `<div class="st-row">${blockLink(t.block.height)}${txLink(t.id)}</div>`)
      .join('')}
    </section><section>${detail}</section>`;
}
