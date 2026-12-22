import { $, esc } from '../studio/ui';
import { EditorView, EditorState, StateEffect, sourceState, position, locate, setDiagnostics } from '../playground/editors';
import { display } from './receipts';
import { changedLine, generated } from './rust';
import type { Lesson } from '@cwscript/academy';
import type { Report } from './checks';

const root = $('#main');
const { starter, solution, checks, companions }: Lesson = JSON.parse(root.dataset.exercise!);
const key = 'cwscript:academy:v1:' + root.dataset.id;
const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('#map [data-lesson]'));
const run = $<HTMLButtonElement>('#check');
const reset = $<HTMLButtonElement>('#restore');
const copy = $<HTMLButtonElement>('#editor [data-copy]');
const status = $('#result');
const pane = $('#receipts');
const editor = new EditorView({ parent: $('#ac-code') });
const phone = matchMedia('(max-width: 960px)');
const source = () => editor.state.doc.toString();
// Astro can emit aria-current="false" on every inactive link.
const current = links.findIndex(a => a.dataset.lesson === root.dataset.id);
const progressKey = (id: string) => 'cwscript:academy:v1:' + id + ':passed';

function storage(id: string, value?: string) {
  try {
    if (value !== undefined) localStorage.setItem(id, value);
    return localStorage.getItem(id);
  } catch {
    $('#saving').textContent = 'Browser storage unavailable. Edits last until you leave.';
    return null;
  }
}

function progress(passed = false) {
  if (passed) storage(progressKey(root.dataset.id!), 'yes');
  const done = links.filter((a, i) => {
    const id = a.dataset.lesson!;
    const completed = (i === current && passed) || storage(progressKey(id)) === 'yes';
    a.querySelector<HTMLElement>('.ac-done')!.hidden = !completed;
    $('i[data-marker="' + id + '"]').classList.toggle('passed', completed);
    return completed;
  }).length;
  $('#completed').textContent = done + ' / ' + links.length + ' passed';
  $('#map-report').textContent = done === links.length ? 'All ' + done + ' lessons passed.' :
    done + ' of ' + links.length + ' lessons passed. Each lesson starts with its own program.';
}

let worker: Worker | undefined;
let timeout = 0;
function cancel() {
  clearTimeout(timeout);
  worker?.terminate();
  worker = undefined;
  run.disabled = false;
}

function update() {
  const text = source();
  copy.dataset.copy = text;
  copy.disabled = !text;
  reset.disabled = text === starter;
}

function changed() {
  cancel();
  update();
  storage(key, source());
  root.dataset.state = 'edited';
  $('#first-error').hidden = true;
  status.textContent = 'Edits pending';
  pane.innerHTML = '<p>Run checks to replay the messages with your changes.</p>';
}

// Reserve the task and let the chapter illustration use spare reading space.
// The text can still scroll on small displays and in chapters with code samples.
const article = $('#lesson article');
const reading = $('#lesson article .ac-reading');
const plate = article.querySelector('img');
const more = $('#read-on');
function measure() {
  const space = article.clientHeight - reading.offsetHeight;
  if (plate) {
    plate.hidden = !phone.matches && space < 72;
    plate.style.maxHeight = phone.matches ? '' : Math.max(0, space) + 'px';
  }
  more.hidden = phone.matches || article.scrollTop + article.clientHeight >= article.scrollHeight - 2;
}
const resize = new ResizeObserver(measure);
resize.observe(article);
resize.observe(reading);
article.onscroll = measure;
more.onclick = () => {
  article.focus({ preventScroll: true });
  article.scrollBy(0, article.clientHeight * .8);
};

function jump(id: string) {
  const section = $('#' + id);
  section.focus({ preventScroll: true });
  section.scrollIntoView({ block: 'start' });
}

function check(manual = true) {
  cancel();
  run.disabled = true;
  root.dataset.state = 'running';
  $('#first-error').hidden = true;
  status.textContent = 'Running checks…';
  pane.replaceChildren();
  editor.dispatch(setDiagnostics(editor.state, []));
  const showResults = manual && phone.matches;

  function finish(report: Report) {
    cancel();
    if ('error' in report) {
      if (showResults) jump('chain');
      const { error, line, column } = report;
      root.dataset.state = 'error';
      status.textContent = line ? 'Source error' : 'Chain unavailable';
      pane.innerHTML = `<p>${esc(error)}</p>`;
      if (line) {
        const issue = locate(editor.state.doc, { severity: 'error', message: error, line, column: column ?? 1 });
        editor.dispatch(setDiagnostics(editor.state, [issue]));
        const go = document.createElement('button');
        go.textContent = `Go to line ${line}, column ${column ?? 1} →`;
        go.onclick = () => {
          if (phone.matches) jump('editor');
          editor.dispatch({ selection: { anchor: issue.from, head: issue.to }, scrollIntoView: true });
          editor.focus();
        };
        pane.append(go);
      }
      return;
    }

    const { receipts, chain } = report;
    const count = receipts.filter(r => r.passed).length;
    const passed = count === checks.steps.length;
    display(checks.steps, receipts, chain);
    if (showResults) jump('chain');
    if (passed) progress(true);
    status.textContent = `${count} / ${checks.steps.length} checks passed`;
    root.dataset.state = passed ? 'passed' : 'mismatch';
  }

  // A returning student's saved draft always runs against the real worker.
  if (!manual && source() === starter) {
    finish(JSON.parse($('#starter-report').textContent!));
    return;
  }
  timeout = window.setTimeout(() => finish({ error: 'The run timed out. Your code is still in the editor.' }), 12000);
  try {
    worker = new Worker(root.dataset.worker!, { type: 'module' });
    worker.onmessage = (e: MessageEvent<Report>) => finish(e.data);
    worker.onerror = () => finish({ error: 'The simulator could not start. Run checks to try again.' });
    worker.postMessage({ source: source(), checks, companions });
  } catch (e) {
    finish({ error: String(e) });
  }
}

function replace(text: string) {
  const old = editor.state.doc;
  const line = changedLine(source(), text);
  const anchor = line && line <= old.lines ? old.line(line).from : 0;
  editor.dispatch({
    changes: { from: 0, to: old.length, insert: text }, selection: { anchor },
    effects: EditorView.scrollIntoView(anchor, { y: 'center' }), userEvent: 'input.replace',
  });
  if (phone.matches) jump('editor');
  editor.focus();
}

function preview(parent: string, doc: string) {
  const container = $(parent);
  if (container.childElementCount) return;
  const view = new EditorView({
    parent: container, state: sourceState(root, doc, () => {}, () => {}),
  });
  view.dispatch({ effects: StateEffect.appendConfig.of([
    EditorState.readOnly.of(true), EditorView.editable.of(false),
    EditorView.contentAttributes.of({ tabindex: '0', 'aria-readonly': 'true' }),
  ]) });
  if (parent === '#ac-answer') {
    const anchor = view.state.doc.line(changedLine(starter, solution)).from;
    view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) });
  }
}

const answer = $<HTMLDialogElement>('#answer');
const map = $<HTMLDialogElement>('#map');
for (const button of root.querySelectorAll<HTMLButtonElement>('[data-dialog]')) {
  button.onclick = () => {
    const id = button.dataset.dialog!;
    const dialog = $<HTMLDialogElement>('#' + id);
    dialog.showModal();
    if (dialog === map) {
      links[current].focus({ preventScroll: true });
      links[current].scrollIntoView({ block: 'center' });
    }
    dialog.onclose = () => position(root, editor.state);
    if (dialog === answer) preview('#ac-answer', solution);
    if (id === 'companion') preview('#ac-companion', Object.values(companions)[0]);
    if (id === 'generated') generated(dialog, source(), root.dataset.compiler!, starter, solution);
  };
}
for (const dialog of root.querySelectorAll('dialog')) {
  dialog.addEventListener('click', e => {
    const rect = dialog.getBoundingClientRect();
    if (e.target === dialog && (e.clientX < rect.left || e.clientX > rect.right ||
      e.clientY < rect.top || e.clientY > rect.bottom)) dialog.close();
  });
}
$('#use-answer').onclick = () => { answer.close(); replace(solution); };
reset.onclick = () => replace(starter);
run.onclick = () => check();
for (const button of root.querySelectorAll<HTMLButtonElement>('[data-jump]')) {
  button.onclick = () => jump(button.dataset.jump!);
}

map.onkeydown = e => {
  const index = links.indexOf(document.activeElement as HTMLAnchorElement);
  const to = { Home: 0, End: links.length - 1, ArrowUp: index - 1, ArrowDown: index + 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  links[(to + links.length) % links.length].focus();
};
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    check();
  }
});
// Lesson navigation also works while focus is in the editor.
document.addEventListener('keydown', e => {
  if (e.isComposing || document.querySelector('dialog[open]')) return;
  if (e.altKey && e.shiftKey && ['ArrowRight', 'ArrowLeft'].includes(e.key)) {
    e.preventDefault();
    e.stopPropagation();
    links[current + (e.key === 'ArrowRight' ? 1 : -1)]?.click();
  }
}, true);
if (/Mac|iPhone|iPad/.test(navigator.userAgent)) $('#check kbd').textContent = '⌘ ↵';
window.addEventListener('storage', () => progress());
window.addEventListener('pageshow', e => { if (e.persisted) progress(); });
editor.setState(sourceState(root, storage(key) ?? starter, changed, check));
position(root, editor.state);
update();
progress();
check(false);
