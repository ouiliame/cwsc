import { playground } from './site';

const html = document.documentElement;
const toggle = document.querySelector<HTMLButtonElement>('#theme')!;
function label() {
  toggle.ariaLabel = 'Switch to ' + (html.dataset.theme === 'dark' ? 'light' : 'dark') + ' theme';
  toggle.title = toggle.ariaLabel;
}
label();
toggle.addEventListener('click', () => {
  html.dataset.theme = html.dataset.theme === 'dark' ? 'light' : 'dark';
  label();
  try { localStorage.setItem('cws-theme', html.dataset.theme); } catch {}
});

for (const version of document.querySelectorAll<HTMLDetailsElement>('.version')) {
  document.addEventListener('click', e => {
    if (!version.contains(e.target as Node)) version.open = false;
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && version.open) {
      version.open = false;
      version.querySelector('summary')!.focus();
    }
  });
}
const menu = document.querySelector<HTMLDialogElement>('#mobile')!;
document.querySelector('#menu-open')!.addEventListener('click', () => menu.showModal());
menu.addEventListener('click', e => {
  if (e.target === menu || (e.target as Element).closest('a')) menu.close();
});

const toolbar = document.querySelector<HTMLTemplateElement>('#toolbar')!;
for (const pre of document.querySelectorAll<HTMLPreElement>('.prose pre.astro-code')) {
  if (pre.closest('.code-frame, .fiddle')) continue;
  const frame = document.createElement('div');
  frame.className = 'code-frame';
  const bar = toolbar.content.firstElementChild!.cloneNode(true) as HTMLElement;
  const lang = pre.dataset.language;
  const cws = lang === 'cws' || lang === 'cwscript';
  bar.querySelector('.filename')!.textContent = cws ? 'CWScript' : lang === 'rust' ? 'Rust' : lang || 'Text';
  const run = bar.querySelector<HTMLAnchorElement>('a')!;
  if (cws && /\bcontract\s+\w+/.test(pre.textContent || '')) run.href = playground(pre.textContent || '');
  else run.remove();
  pre.before(frame);
  frame.append(bar, pre);
}

const message = document.querySelector('.copy-message')!;
let timeout: number;
document.addEventListener('click', async event => {
  const button = (event.target as Element).closest<HTMLElement>('[data-copy]');
  if (!button) return;
  const code = button.dataset.copy || button.closest('.code-frame')?.querySelector('pre')?.textContent;
  if (!code) return;
  clearTimeout(timeout);
  try {
    await navigator.clipboard.writeText(code);
    button.classList.add('copied');
    message.textContent = 'Copied';
    window.setTimeout(() => button.classList.remove('copied'), 1600);
  } catch {
    message.textContent = 'Clipboard unavailable. Select the text to copy it.';
  }
  timeout = window.setTimeout(() => message.textContent = '', 1800);
});

for (const group of document.querySelectorAll<HTMLElement>('[data-tabs]')) {
  const tabs = [...group.querySelectorAll<HTMLButtonElement>(':scope > [role=tablist] > button')];
  const panels = [...group.querySelectorAll<HTMLElement>(':scope > [role=tabpanel]')];
  const select = (index: number) => {
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
    group.dispatchEvent(new CustomEvent('tabselect', { detail: index }));
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(i));
    tab.addEventListener('keydown', event => {
      const destination = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (destination === undefined) return;
      event.preventDefault();
      const next = (destination + tabs.length) % tabs.length;
      tabs[next].focus();
      select(next);
    });
  });
}

const toc = [...document.querySelectorAll<HTMLAnchorElement>('.toc a')];
if (toc.length) {
  const headings = toc.map(link => document.getElementById(decodeURIComponent(link.hash.slice(1))));
  const update = () => {
    const index = headings.reduce((last, heading, i) =>
      heading && heading.getBoundingClientRect().top < 140 ? i : last, 0);
    toc.forEach((a, i) => i === index ? a.setAttribute('aria-current', 'location') : a.removeAttribute('aria-current'));
  };
  update();
  window.addEventListener('scroll', update, { passive: true });
}

// A long reference should reopen at the active construct without moving the article.
function revealItem(panel: HTMLElement | null) {
  const active = panel?.querySelector<HTMLElement>('[aria-current="page"]');
  if (!panel || !active) return;
  const top = active.getBoundingClientRect().top - panel.getBoundingClientRect().top;
  if (top > panel.clientHeight - 60) panel.scrollTop += top - panel.clientHeight / 2;
}
revealItem(document.querySelector('.left'));
menu.addEventListener('toggle', () => { if (menu.open) revealItem(menu); });
