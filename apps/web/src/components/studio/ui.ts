import { href } from '@/utils/site';
import type { Coin, Receipt } from './types';

export const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
export const esc = (v: unknown) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
export const json = (v: unknown) => '<pre>' + esc(JSON.stringify(v, null, 2)) + '</pre>';
export const option = (key: string | number, title: string, active: boolean) =>
  `<option value="${esc(key)}" ${active ? 'selected' : ''}>${esc(title)}</option>`;
export const explorerUrl = (type: string, id: string | number) =>
  href('explorer/') + '?' + type + '=' + encodeURIComponent(id);
export const link = (type: string, id: string | number, label = String(id)) =>
  `<a class="st-link" href="${explorerUrl(type, id)}">${esc(label)}</a>`;
export const addressLink = (addr: string) => link('address', addr);
export const blockLink = (n: number) => link('block', n, 'Block ' + n);
export const txLink = (n: number) => link('tx', n, 'Tx ' + n);
export const txName = (r: Receipt) =>
  r.kind === 'instantiate' ? 'instantiate' : (Object.keys(r.msg)[0] ?? r.kind);
export const coins = (items: Coin[]) =>
  items.map((c) => esc(c.amount) + ' ' + esc(c.denom)).join(', ') || '0';
export const snake = (s: string) =>
  s
    .replace(/^#/, '')
    .replace(/([A-Z])/g, '_$1')
    .replace(/^_/, '')
    .toLowerCase();
export const addrOf = (r: Receipt) => r.address || r.trace[0]?.address || '';
export const press = (act: string, label: string, selected: boolean) =>
  `<button data-act="${act}" aria-pressed="${selected}">${esc(label)}</button>`;
export const button = (act: string, label: string, value = '') =>
  `<button data-act="${act}" data-value="${esc(value)}">${esc(label)}</button>`;

export function notify(message = '') {
  $('#notice').textContent = message;
}
export function showDialog(title: string, content: string) {
  const dialog = $<HTMLDialogElement>('#session');
  dialog.innerHTML = `<div class="st-bar"><h2 id="session-title">${esc(title)}</h2>
    <button data-act="close" aria-label="Close dialog">×</button></div><div class="st-dialog">${content}</div>`;
  if (!dialog.open) dialog.showModal();
}
