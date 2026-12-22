import Compiler from '@/utils/compiler.worker?worker';
import { EditorView, showFile, outline, type Issue } from '../playground/editors';
import { $ } from '../studio/ui';

let output: EditorView | undefined;

// Both previews start at the first changed line. Lesson authors specify only
// the source edit, so a new line above it cannot invalidate a line number.
export function changedLine(starter: string, solution: string) {
  const original = starter.split('\n');
  return solution.split('\n').findIndex((line, i) => line !== original[i]) + 1;
}

// Open the generated file at the handler that contains the exercise's edit.
// The full declaration list is still usable if the learner rewrites that handler.
function target(starter: string, solution: string) {
  const lines = solution.split('\n');
  for (const row of lines.slice(0, changedLine(starter, solution)).reverse()) {
    const handler = row.match(/^\s*(exec|query|reply\.\w+)\s+#?(\w+)/);
    if (handler) return 'fn ' + handler[1].replace('.', '_') + '_' + handler[2] + '_impl';
    if (row.includes('#instantiate')) return 'fn instantiate_impl';
  }
}

export function generated(dialog: HTMLDialogElement, source: string, url: string, starter: string, solution: string) {
  const select = $<HTMLSelectElement>('#jump-rust');
  const copy = $<HTMLButtonElement>('#generated [data-copy]');
  const info = $('#rust-status');
  const container = $('#ac-generated');
  select.hidden = true;
  copy.disabled = true;
  container.hidden = true;
  info.textContent = 'Generating Rust in this tab…';
  const worker = new Compiler();
  const timeout = window.setTimeout(() => failed('The compiler timed out.'), 15000);
  const close = () => { worker.terminate(); clearTimeout(timeout); };
  function failed(message: string) {
    close();
    info.textContent = message;
  }
  dialog.onclose = close;
  worker.onerror = () => failed('Could not start the browser compiler.');
  worker.onmessage = ({ data }: MessageEvent<{ files: Record<string, string>; diagnostics: Issue[] }>) => {
    close();
    const rust = data.files['src/lib.rs'];
    info.textContent = data.diagnostics.map(d => `Line ${d.line}, column ${d.column}. ${d.message}`).join('\n');
    if (!rust) return;
    container.hidden = false;
    const view = output ??= new EditorView({ parent: container });
    showFile(view, rust, 'rust');
    copy.dataset.copy = rust;
    copy.disabled = false;
    select.hidden = false;
    outline(select, rust);
    function go() {
      const offset = Number(select.value);
      view.dispatch({ selection: { anchor: offset }, effects: EditorView.scrollIntoView(offset, { y: 'start' }) });
    }
    select.onchange = go;
    const label = target(starter, solution);
    const item = Array.from(select.options).find(o => o.text === label);
    if (item) select.value = item.value;
    go();
  };
  worker.postMessage({ url, source });
}
